-- Phase 1 checkout runtime fixes:
--   1. Transactional expected-price parity validation in create_bkash_checkout_order.
--   2. Safe idempotent-retry expiry guard (never expire attempts with a bKash session).
--   3. Strict exact-host bKash checkout URL validation for sandbox and production hosts.
-- Apply after 202611240001_bkash_payment_foundation.sql and 202611240002_bkash_backend_security.sql.

begin;

do $precheck$
declare
  v_role pg_catalog.pg_roles%rowtype;
begin
  select *
    into v_role
  from pg_catalog.pg_roles
  where rolname = 'checkout_executor';

  if not found then
    raise exception 'checkout_executor is missing; apply Phase 1 and Phase 2 migrations first';
  end if;

  if v_role.rolsuper or v_role.rolbypassrls or v_role.rolcanlogin then
    raise exception 'checkout_executor has unsafe role attributes; inspect it before continuing';
  end if;

  if to_regnamespace('checkout_private') is null
     or to_regclass('checkout_private.bkash_payment_state') is null then
    raise exception 'checkout_private.bkash_payment_state is missing; apply 202611240002_bkash_backend_security.sql first';
  end if;
end
$precheck$;

drop function if exists checkout_private.create_bkash_checkout_order(
  jsonb,
  text,
  text,
  text,
  jsonb,
  uuid
);

create or replace function checkout_private.create_bkash_checkout_order(
  p_items jsonb,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_shipping_address jsonb,
  p_idempotency_key uuid,
  p_expected_items jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_name text;
  v_email text;
  v_phone text;
  v_canonical_items jsonb;
  v_expected_item_keys jsonb;
  v_locked_categories text[];
  v_input_count integer;
  v_matched_count integer := 0;
  v_subtotal numeric(12,2) := 0;
  v_order_id uuid;
  v_order_number text;
  v_order_sequence bigint;
  v_attempt public.payment_attempts%rowtype;
  v_existing_order public.orders%rowtype;
  v_create_state text;
  v_product record;
begin
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required'
      using errcode = '22023';
  end if;

  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array' then
    raise exception 'Items must be a JSON array'
      using errcode = '22023';
  end if;

  v_input_count := pg_catalog.jsonb_array_length(p_items);
  if v_input_count < 1 or v_input_count > 50 then
    raise exception 'Checkout must contain between 1 and 50 distinct products'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_items) as element(item)
    where pg_catalog.jsonb_typeof(element.item) <> 'object'
       or not (element.item ?& array['product_id', 'quantity'])
       or (element.item - 'product_id' - 'quantity') <> '{}'::jsonb
       or coalesce(pg_catalog.jsonb_typeof(element.item -> 'product_id'), '') <> 'string'
       or coalesce(pg_catalog.jsonb_typeof(element.item -> 'quantity'), '') <> 'number'
       or coalesce(element.item ->> 'product_id', '') !~*
          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(element.item ->> 'quantity', '') !~ '^[1-9][0-9]{0,3}$'
       or case
            when coalesce(element.item ->> 'quantity', '') ~ '^[1-9][0-9]{0,3}$'
              then (element.item ->> 'quantity')::integer > 1000
            else false
          end
  ) then
    raise exception 'Each item must contain only a valid product_id and quantity'
      using errcode = '22023';
  end if;

  if exists (
    select line.product_id
    from pg_catalog.jsonb_to_recordset(p_items) as line(product_id uuid, quantity integer)
    group by line.product_id
    having pg_catalog.count(*) > 1
  ) then
    raise exception 'Duplicate product IDs are not allowed; combine their quantities'
      using errcode = '22023';
  end if;

  select pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object('product_id', line.product_id, 'quantity', line.quantity)
    order by line.product_id
  )
  into v_canonical_items
  from pg_catalog.jsonb_to_recordset(p_items) as line(product_id uuid, quantity integer);

  if p_expected_items is not null then
    if pg_catalog.jsonb_typeof(p_expected_items) <> 'array' then
      raise exception 'Expected items must be a JSON array'
        using errcode = '22023';
    end if;

    if pg_catalog.jsonb_array_length(p_expected_items) <> v_input_count then
      raise exception 'Expected items must match the checkout items'
        using errcode = '22023';
    end if;

    if exists (
      select 1
      from pg_catalog.jsonb_array_elements(p_expected_items) as element(item)
      where pg_catalog.jsonb_typeof(element.item) <> 'object'
         or not (element.item ?& array['product_id', 'quantity', 'expected_unit_price'])
         or (element.item - 'product_id' - 'quantity' - 'expected_unit_price') <> '{}'::jsonb
         or coalesce(pg_catalog.jsonb_typeof(element.item -> 'product_id'), '') <> 'string'
         or coalesce(pg_catalog.jsonb_typeof(element.item -> 'quantity'), '') <> 'number'
         or coalesce(pg_catalog.jsonb_typeof(element.item -> 'expected_unit_price'), '') <> 'string'
         or coalesce(element.item ->> 'product_id', '') !~*
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or coalesce(element.item ->> 'quantity', '') !~ '^[1-9][0-9]{0,3}$'
         or case
              when coalesce(element.item ->> 'quantity', '') ~ '^[1-9][0-9]{0,3}$'
                then (element.item ->> 'quantity')::integer > 1000
              else false
            end
         or coalesce(element.item ->> 'expected_unit_price', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
         or case
              when coalesce(element.item ->> 'expected_unit_price', '') ~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
                then (element.item ->> 'expected_unit_price')::numeric <= 0
              else false
            end
    ) then
      raise exception 'Each expected item must contain a valid product_id, quantity, and expected_unit_price'
        using errcode = '22023';
    end if;

    if exists (
      select line.product_id
      from pg_catalog.jsonb_to_recordset(p_expected_items) as line(
        product_id uuid,
        quantity integer,
        expected_unit_price text
      )
      group by line.product_id
      having pg_catalog.count(*) > 1
    ) then
      raise exception 'Duplicate product IDs are not allowed in expected items'
        using errcode = '22023';
    end if;

    select pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('product_id', line.product_id, 'quantity', line.quantity)
      order by line.product_id
    )
    into v_expected_item_keys
    from pg_catalog.jsonb_to_recordset(p_expected_items) as line(
      product_id uuid,
      quantity integer,
      expected_unit_price text
    );

    if v_expected_item_keys is distinct from v_canonical_items then
      raise exception 'Expected items must match the checkout items'
        using errcode = '22023';
    end if;
  end if;

  v_name := pg_catalog.btrim(coalesce(p_customer_name, ''));
  if pg_catalog.char_length(v_name) not between 1 and 160 then
    raise exception 'Customer name must contain between 1 and 160 characters'
      using errcode = '22023';
  end if;

  v_email := nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_customer_email, ''))), '');
  if v_email is not null and (
    pg_catalog.char_length(v_email) > 254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ) then
    raise exception 'Customer email is invalid'
      using errcode = '22023';
  end if;

  v_phone := nullif(pg_catalog.btrim(coalesce(p_customer_phone, '')), '');
  if v_phone is not null and v_phone !~ '^[+0-9() .-]{7,32}$' then
    raise exception 'Customer phone is invalid'
      using errcode = '22023';
  end if;

  if p_shipping_address is null
     or pg_catalog.jsonb_typeof(p_shipping_address) <> 'object'
     or p_shipping_address = '{}'::jsonb
     or pg_catalog.octet_length(p_shipping_address::text) > 4096 then
    raise exception 'A valid shipping address is required'
      using errcode = '22023';
  end if;

  -- Serialize retries with the same key before checking or creating rows.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_idempotency_key::text, 0)
  );

  select *
    into v_attempt
  from public.payment_attempts as attempt
  where attempt.idempotency_key = p_idempotency_key
  for update;

  if found then
    select state.create_state
      into v_create_state
    from checkout_private.bkash_payment_state as state
    where state.attempt_id = v_attempt.id
    for update;

    -- Only expire an overdue attempt automatically before any bKash session
    -- was started. Once a payment ID exists or creation left 'ready', server
    -- reconciliation or payment status checks must resolve it.
    if v_attempt.status = 'pending'
       and v_attempt.bkash_payment_id is null
       and v_create_state = 'ready'
       and v_attempt.expires_at <= pg_catalog.clock_timestamp() then
      perform checkout_private.release_bkash_checkout_reservation(v_attempt.id, 'expired');
      select *
        into v_attempt
      from public.payment_attempts as attempt
      where attempt.id = v_attempt.id;
    end if;

    select *
      into v_existing_order
    from public.orders as order_row
    where order_row.id = v_attempt.order_id;

    if v_attempt.checkout_items is distinct from v_canonical_items
       or v_existing_order.customer_name is distinct from v_name
       or v_existing_order.customer_email is distinct from v_email
       or v_existing_order.customer_phone is distinct from v_phone
       or v_existing_order.shipping_address is distinct from p_shipping_address then
      raise exception 'This idempotency key was already used for a different checkout'
        using errcode = '22023';
    end if;

    return pg_catalog.jsonb_build_object(
      'order_id', v_existing_order.id,
      'order_number', v_existing_order.order_number,
      'payment_attempt_id', v_attempt.id,
      'amount', v_attempt.expected_amount,
      'currency', v_attempt.currency,
      'status', v_attempt.status,
      'expires_at', v_attempt.expires_at
    );
  end if;

  -- Opportunistically release overdue reservations that never started a bKash session.
  perform checkout_private.expire_pending_bkash_attempts(100);

  -- Lock categories in slug order before products. This keeps category
  -- deactivation and slug changes from racing checkout while avoiding
  -- product-dependent category lock order.
  select coalesce(
    pg_catalog.array_agg(category.slug order by category.slug),
    array[]::text[]
  )
  into v_locked_categories
  from pg_catalog.jsonb_to_recordset(v_canonical_items) as line(product_id uuid, quantity integer)
  join public.products as product on product.id = line.product_id
  join public.categories as category on category.slug = product.category;

  perform category.slug
  from public.categories as category
  where category.slug = any(v_locked_categories)
  order by category.slug
  for share of category;

  -- Product rows are then locked in a stable ID order for stock serialization.
  perform product.id
  from pg_catalog.jsonb_to_recordset(v_canonical_items) as line(product_id uuid, quantity integer)
  join public.products as product on product.id = line.product_id
  order by product.id
  for update of product;

  -- The locked rows are now stable through the order and stock writes.
  for v_product in
    select product.id,
           product.name,
           product.price,
           product.stock,
           product.active,
           product.category as category_slug,
           category.active as category_active,
           line.quantity,
           expected_line.expected_unit_price
    from pg_catalog.jsonb_to_recordset(v_canonical_items) as line(product_id uuid, quantity integer)
    join public.products as product on product.id = line.product_id
    join public.categories as category on category.slug = product.category
    left join pg_catalog.jsonb_to_recordset(
      coalesce(p_expected_items, '[]'::jsonb)
    ) as expected_line(product_id uuid, quantity integer, expected_unit_price text)
      on expected_line.product_id = product.id
    order by product.id
  loop
    v_matched_count := v_matched_count + 1;

    if not (v_product.category_slug = any(v_locked_categories)) then
      raise exception 'Product catalogue changed during checkout; please retry'
        using errcode = 'P0001';
    end if;

    if not v_product.active or not v_product.category_active then
      raise exception 'One or more products are unavailable'
        using errcode = 'P0001';
    end if;

    if p_expected_items is not null
       and (
         v_product.expected_unit_price is null
         or v_product.price <> v_product.expected_unit_price::numeric(12,2)
       ) then
      raise exception 'Product price changed during checkout; please review your summary'
        using errcode = 'P0001';
    end if;

    if v_product.stock < v_product.quantity then
      raise exception 'Insufficient stock for one or more products'
        using errcode = 'P0001';
    end if;

    v_subtotal := v_subtotal + (v_product.price * v_product.quantity);
  end loop;

  if v_matched_count <> v_input_count then
    raise exception 'One or more products are unavailable'
      using errcode = 'P0001';
  end if;

  v_order_sequence := pg_catalog.nextval('public.checkout_order_number_seq');
  v_order_number :=
    'ZT-' ||
    pg_catalog.to_char(pg_catalog.clock_timestamp() at time zone 'UTC', 'YYYYMMDD') ||
    '-' ||
    pg_catalog.lpad(
      v_order_sequence::text,
      greatest(10, pg_catalog.char_length(v_order_sequence::text)),
      '0'
    );

  insert into public.orders (
    order_number,
    customer_name,
    customer_email,
    customer_phone,
    shipping_address,
    subtotal,
    delivery_fee,
    total,
    payment_method,
    payment_status,
    status
  )
  values (
    v_order_number,
    v_name,
    v_email,
    v_phone,
    p_shipping_address,
    v_subtotal,
    0,
    v_subtotal,
    'bkash',
    'pending',
    'pending'
  )
  returning id into v_order_id;

  update public.products as product
  set stock = product.stock - line.quantity
  from pg_catalog.jsonb_to_recordset(v_canonical_items) as line(product_id uuid, quantity integer)
  where product.id = line.product_id;

  insert into public.order_items (
    order_id,
    product_id,
    product_name,
    quantity,
    unit_price
  )
  select v_order_id,
         product.id,
         product.name,
         line.quantity,
         product.price
  from pg_catalog.jsonb_to_recordset(v_canonical_items) as line(product_id uuid, quantity integer)
  join public.products as product on product.id = line.product_id
  order by product.id;

  insert into public.payment_attempts (
    order_id,
    expected_amount,
    currency,
    status,
    idempotency_key,
    checkout_items,
    expires_at
  )
  values (
    v_order_id,
    v_subtotal,
    'BDT',
    'pending',
    p_idempotency_key,
    v_canonical_items,
    pg_catalog.clock_timestamp() + interval '15 minutes'
  )
  returning * into v_attempt;

  return pg_catalog.jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'payment_attempt_id', v_attempt.id,
    'amount', v_attempt.expected_amount,
    'currency', v_attempt.currency,
    'status', v_attempt.status,
    'expires_at', v_attempt.expires_at
  );
end
$function$;

comment on function checkout_private.create_bkash_checkout_order(jsonb, text, text, text, jsonb, uuid, jsonb) is
  'Creates a pending bKash order, validates optional expected quote prices against live DB prices, reserves stock, and creates one idempotent payment attempt.';

create or replace function checkout_private.record_bkash_payment_created(
  p_attempt_id uuid,
  p_payment_id text,
  p_checkout_url text,
  p_callback_signatures jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_attempt public.payment_attempts%rowtype;
  v_state checkout_private.bkash_payment_state%rowtype;
begin
  if p_payment_id is null or pg_catalog.char_length(p_payment_id) not between 1 and 200
     or p_checkout_url is null
     or p_checkout_url !~ '^https://(sandbox\.payment\.bkash\.com|shop\.bkash\.com|payment\.bkash\.com)/'
     or pg_catalog.char_length(p_checkout_url) > 4096
     or p_callback_signatures is null
     or pg_catalog.jsonb_typeof(p_callback_signatures) <> 'object'
     or pg_catalog.jsonb_object_length(p_callback_signatures) <> 3
     or not (p_callback_signatures ?& array['success', 'failure', 'cancel'])
     or pg_catalog.jsonb_typeof(p_callback_signatures -> 'success') <> 'string'
     or pg_catalog.jsonb_typeof(p_callback_signatures -> 'failure') <> 'string'
     or pg_catalog.jsonb_typeof(p_callback_signatures -> 'cancel') <> 'string'
     or exists (
       select 1
       from pg_catalog.jsonb_each_text(p_callback_signatures) as signature_entry(key, value)
       where pg_catalog.char_length(signature_entry.value) not between 1 and 255
     ) then
    raise exception 'Invalid bKash payment creation result'
      using errcode = '22023';
  end if;

  select *
    into v_attempt
  from public.payment_attempts as attempt
  where attempt.id = p_attempt_id
  for update;

  if not found then
    raise exception 'Checkout attempt was not found'
      using errcode = 'P0002';
  end if;

  select *
    into v_state
  from checkout_private.bkash_payment_state as state
  where state.attempt_id = p_attempt_id
  for update;

  if v_attempt.status <> 'pending' then
    raise exception 'Checkout attempt is no longer pending'
      using errcode = '23514';
  end if;

  if v_state.create_state = 'created' then
    if v_attempt.bkash_payment_id is distinct from p_payment_id
       or v_state.checkout_url is distinct from p_checkout_url
       or v_state.callback_signatures is distinct from p_callback_signatures then
      raise exception 'Payment creation result conflicts with the saved session'
        using errcode = '23514';
    end if;
  elsif v_state.create_state = 'creating'
        and v_attempt.bkash_payment_id is null then
    update public.payment_attempts
    set bkash_payment_id = p_payment_id
    where id = p_attempt_id;

    update checkout_private.bkash_payment_state
    set create_state = 'created',
        execute_state = 'ready',
        checkout_url = p_checkout_url,
        callback_signatures = p_callback_signatures,
        provider_expires_at = pg_catalog.clock_timestamp() + interval '24 hours',
        reconcile_lease_until = null,
        updated_at = pg_catalog.clock_timestamp()
    where attempt_id = p_attempt_id;

    select *
      into v_state
    from checkout_private.bkash_payment_state as state
    where state.attempt_id = p_attempt_id;
  else
    raise exception 'Payment creation is not in a recordable state'
      using errcode = '23514';
  end if;

  return pg_catalog.jsonb_build_object(
    'payment_attempt_id', p_attempt_id,
    'payment_id', p_payment_id,
    'checkout_url', p_checkout_url,
    'provider_expires_at', coalesce(
      v_state.provider_expires_at,
      pg_catalog.clock_timestamp() + interval '24 hours'
    )
  );
end
$function$;

revoke all on function checkout_private.create_bkash_checkout_order(jsonb, text, text, text, jsonb, uuid, jsonb) from public, anon, authenticated;
grant execute on function checkout_private.create_bkash_checkout_order(jsonb, text, text, text, jsonb, uuid, jsonb) to checkout_executor;

revoke all on function checkout_private.record_bkash_payment_created(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function checkout_private.record_bkash_payment_created(uuid, text, text, jsonb) to checkout_executor;

notify pgrst, 'reload schema';
commit;
