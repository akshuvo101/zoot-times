-- bKash-only checkout database foundation.
-- Apply after migrations 202611230001 through 202611230004.
-- This migration does not rewrite existing orders or payment records.

do $role$
begin
  if exists (
    select 1
    from pg_catalog.pg_roles
    where rolname = 'checkout_executor'
  ) then
    raise exception 'checkout_executor already exists; inspect it before applying this migration';
  end if;

  create role checkout_executor
    nosuperuser nocreatedb nocreaterole noinherit noreplication
    nologin nobypassrls;
end
$role$;

create schema checkout_private;
revoke all on schema checkout_private from public, anon, authenticated;
grant usage on schema checkout_private to checkout_executor;
revoke all on schema public from checkout_executor;
comment on schema checkout_private is
  'Private server-only checkout functions; do not expose this schema through Supabase Data API.';

create sequence public.checkout_order_number_seq;
revoke all on sequence public.checkout_order_number_seq from public, anon, authenticated, checkout_executor;

create table public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null default 'bkash' check (provider = 'bkash'),
  bkash_payment_id text check (bkash_payment_id is null or char_length(bkash_payment_id) between 1 and 200),
  bkash_transaction_id text check (bkash_transaction_id is null or char_length(bkash_transaction_id) between 1 and 200),
  expected_amount numeric(12,2) not null check (expected_amount > 0),
  currency text not null default 'BDT' check (currency = 'BDT'),
  status text not null default 'pending'
    check (status in ('pending', 'succeeded', 'failed', 'cancelled', 'expired')),
  idempotency_key uuid not null unique,
  checkout_items jsonb not null check (jsonb_typeof(checkout_items) = 'array'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.payment_attempts is
  'Private bKash payment-attempt ledger. Never store bKash credentials or access tokens here.';
comment on column public.payment_attempts.checkout_items is
  'Canonical product UUID and quantity pairs used to safely replay an idempotent checkout request.';
comment on column public.payment_attempts.status is
  'pending may become succeeded only after server-side bKash verification; terminal states are not reusable.';

create unique index payment_attempts_bkash_payment_id_uidx
  on public.payment_attempts (bkash_payment_id)
  where bkash_payment_id is not null;
create unique index payment_attempts_bkash_transaction_id_uidx
  on public.payment_attempts (bkash_transaction_id)
  where bkash_transaction_id is not null;
create unique index payment_attempts_one_pending_per_order_uidx
  on public.payment_attempts (order_id)
  where status = 'pending';
create index payment_attempts_order_id_idx
  on public.payment_attempts (order_id, created_at desc);
create index payment_attempts_pending_expiry_idx
  on public.payment_attempts (expires_at, id)
  where status = 'pending';
create index orders_payment_status_idx
  on public.orders (payment_status, created_at desc);

drop trigger if exists payment_attempts_set_updated_at on public.payment_attempts;
create trigger payment_attempts_set_updated_at
  before update on public.payment_attempts
  for each row execute function public.set_updated_at();

create or replace function checkout_private.guard_bkash_payment_attempt_update()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.id is distinct from old.id
     or new.order_id is distinct from old.order_id
     or new.provider is distinct from old.provider
     or new.expected_amount is distinct from old.expected_amount
     or new.currency is distinct from old.currency
     or new.idempotency_key is distinct from old.idempotency_key
     or new.checkout_items is distinct from old.checkout_items
     or new.expires_at is distinct from old.expires_at
     or new.created_at is distinct from old.created_at then
    raise exception 'Payment attempt identity and expected amount are immutable'
      using errcode = '23514';
  end if;

  if old.status <> 'pending' then
    raise exception 'Terminal payment attempts cannot be modified'
      using errcode = '23514';
  end if;

  if new.status not in ('pending', 'succeeded', 'failed', 'cancelled', 'expired') then
    raise exception 'Invalid payment attempt state'
      using errcode = '23514';
  end if;

  if old.bkash_payment_id is not null
     and new.bkash_payment_id is distinct from old.bkash_payment_id then
    raise exception 'bKash payment ID cannot be replaced'
      using errcode = '23514';
  end if;

  if old.bkash_transaction_id is not null
     and new.bkash_transaction_id is distinct from old.bkash_transaction_id then
    raise exception 'bKash transaction ID cannot be replaced'
      using errcode = '23514';
  end if;

  return new;
end
$function$;

drop trigger if exists payment_attempts_guard_state on public.payment_attempts;
create trigger payment_attempts_guard_state
  before update on public.payment_attempts
  for each row execute function checkout_private.guard_bkash_payment_attempt_update();
revoke all on function checkout_private.guard_bkash_payment_attempt_update() from public, anon, authenticated, checkout_executor;

alter table public.payment_attempts enable row level security;
revoke all on public.payment_attempts from public, anon, authenticated, checkout_executor;
grant select on public.payment_attempts to authenticated;

drop policy if exists "Owners read payment attempts" on public.payment_attempts;
create policy "Owners read payment attempts"
  on public.payment_attempts
  for select to authenticated
  using ((select public.is_owner()));

-- Keep the existing owner order-status workflow, but do not let API roles
-- insert orders or update payment fields directly.
revoke insert, update, delete on public.orders from public, anon, authenticated;
grant update (status) on public.orders to authenticated;
revoke insert, update, delete on public.order_items from public, anon, authenticated;

create or replace function checkout_private.release_bkash_checkout_reservation(
  p_attempt_id uuid,
  p_terminal_status text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order_id uuid;
  v_expires_at timestamptz;
  v_order_payment_status text;
  v_final_status text;
  v_reservation record;
begin
  if p_terminal_status is null
     or p_terminal_status not in ('failed', 'cancelled', 'expired') then
    raise exception 'Only failed, cancelled, or expired attempts can release stock'
      using errcode = '22023';
  end if;

  select attempt.order_id, attempt.expires_at
    into v_order_id, v_expires_at
  from public.payment_attempts as attempt
  where attempt.id = p_attempt_id
    and attempt.status = 'pending'
  for update;

  if not found then
    return false;
  end if;

  select order_row.payment_status
    into v_order_payment_status
  from public.orders as order_row
  where order_row.id = v_order_id
  for update;

  if v_order_payment_status is distinct from 'pending' then
    raise exception 'Pending payment attempt is inconsistent with its order'
      using errcode = '23514';
  end if;

  if p_terminal_status = 'expired'
     and v_expires_at > pg_catalog.clock_timestamp() then
    return false;
  end if;

  v_final_status := case
    when v_expires_at <= pg_catalog.clock_timestamp() then 'expired'
    else p_terminal_status
  end;

  update public.payment_attempts
  set status = v_final_status
  where id = p_attempt_id
    and status = 'pending';

  -- Lock affected products in stable order before restoring their available stock.
  perform product.id
  from public.products as product
  join public.order_items as item on item.product_id = product.id
  where item.order_id = v_order_id
  order by product.id
  for update of product;

  for v_reservation in
    select item.product_id, pg_catalog.sum(item.quantity)::bigint as quantity
    from public.order_items as item
    where item.order_id = v_order_id
      and item.product_id is not null
    group by item.product_id
    order by item.product_id
  loop
    update public.products as product
    set stock = product.stock + v_reservation.quantity
    where product.id = v_reservation.product_id;
  end loop;

  update public.orders as order_row
  set payment_status = 'failed',
      status = case
        when order_row.status = 'pending' then 'cancelled'
        else order_row.status
      end
  where order_row.id = v_order_id
    and order_row.payment_status = 'pending';

  return true;
end
$function$;

comment on function checkout_private.release_bkash_checkout_reservation(uuid, text) is
  'Moves one pending attempt to failed, cancelled, or expired and releases its stock reservation exactly once. Never marks payment as paid.';

create or replace function checkout_private.expire_pending_bkash_attempts(p_batch_size integer default 100)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_expired_count integer := 0;
  v_attempt_id uuid;
begin
  if p_batch_size is null or p_batch_size < 1 or p_batch_size > 500 then
    raise exception 'Batch size must be between 1 and 500'
      using errcode = '22023';
  end if;

  for v_attempt_id in
    select attempt.id
    from public.payment_attempts as attempt
    where attempt.status = 'pending'
      and attempt.expires_at <= pg_catalog.clock_timestamp()
    order by attempt.expires_at, attempt.id
    limit p_batch_size
    for update skip locked
  loop
    if checkout_private.release_bkash_checkout_reservation(v_attempt_id, 'expired') then
      v_expired_count := v_expired_count + 1;
    end if;
  end loop;

  return v_expired_count;
end
$function$;

comment on function checkout_private.expire_pending_bkash_attempts(integer) is
  'Expires a bounded batch of overdue pending attempts and releases each reservation exactly once.';

create or replace function checkout_private.create_bkash_checkout_order(
  p_items jsonb,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_shipping_address jsonb,
  p_idempotency_key uuid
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
  v_locked_categories text[];
  v_input_count integer;
  v_matched_count integer := 0;
  v_subtotal numeric(12,2) := 0;
  v_order_id uuid;
  v_order_number text;
  v_order_sequence bigint;
  v_attempt public.payment_attempts%rowtype;
  v_existing_order public.orders%rowtype;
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
  where attempt.idempotency_key = p_idempotency_key;

  if found then
    if v_attempt.status = 'pending'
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

  -- Opportunistically release overdue reservations. A scheduled invocation
  -- is still required to release them when no new checkout is submitted.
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
           line.quantity
    from pg_catalog.jsonb_to_recordset(v_canonical_items) as line(product_id uuid, quantity integer)
    join public.products as product on product.id = line.product_id
    join public.categories as category on category.slug = product.category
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

comment on function checkout_private.create_bkash_checkout_order(jsonb, text, text, text, jsonb, uuid) is
  'Creates a pending bKash order, snapshots database prices, reserves stock, and creates one idempotent payment attempt. Does not verify or mark payment as paid.';

revoke all on function checkout_private.release_bkash_checkout_reservation(uuid, text) from public, anon, authenticated;
revoke all on function checkout_private.expire_pending_bkash_attempts(integer) from public, anon, authenticated;
revoke all on function checkout_private.create_bkash_checkout_order(jsonb, text, text, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function checkout_private.release_bkash_checkout_reservation(uuid, text) to checkout_executor;
grant execute on function checkout_private.expire_pending_bkash_attempts(integer) to checkout_executor;
grant execute on function checkout_private.create_bkash_checkout_order(jsonb, text, text, text, jsonb, uuid) to checkout_executor;

notify pgrst, 'reload schema';
