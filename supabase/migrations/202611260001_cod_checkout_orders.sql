-- Guest COD checkout: create an unpaid order, snapshot line items, and reserve stock atomically.
-- Apply after the existing checkout/payment migrations.

begin;

alter table public.orders
  add column if not exists checkout_idempotency_key uuid,
  add column if not exists checkout_payload_hash text;

create unique index if not exists orders_checkout_idempotency_key_uidx
  on public.orders (checkout_idempotency_key)
  where checkout_idempotency_key is not null;

create or replace function checkout_private.create_cod_checkout_order(
  p_items jsonb,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_shipping_address jsonb,
  p_idempotency_key uuid,
  p_expected_items jsonb,
  p_checkout_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_name text := pg_catalog.btrim(coalesce(p_customer_name, ''));
  v_email text := nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_customer_email, ''))), '');
  v_phone text := nullif(pg_catalog.btrim(coalesce(p_customer_phone, '')), '');
  v_canonical_items jsonb;
  v_locked_categories text[];
  v_input_count integer;
  v_matched_count integer := 0;
  v_subtotal numeric(12,2) := 0;
  v_order_id uuid;
  v_order_number text;
  v_order_sequence bigint;
  v_existing public.orders%rowtype;
  v_product record;
begin
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required' using errcode = '22023';
  end if;
  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array' then
    raise exception 'Items must be an array' using errcode = '22023';
  end if;
  v_input_count := pg_catalog.jsonb_array_length(p_items);
  if v_input_count < 1 or v_input_count > 50 then
    raise exception 'Checkout must contain 1 to 50 products' using errcode = '22023';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_items) e(item)
    where pg_catalog.jsonb_typeof(e.item) <> 'object'
       or not (e.item ?& array['product_id','quantity'])
       or (e.item - 'product_id' - 'quantity') <> '{}'::jsonb
       or coalesce(e.item->>'product_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(e.item->>'quantity','') !~ '^[1-9][0-9]{0,3}$'
       or (e.item->>'quantity')::integer > 1000
  ) then
    raise exception 'Invalid checkout items' using errcode = '22023';
  end if;
  if exists (
    select x.product_id from pg_catalog.jsonb_to_recordset(p_items) x(product_id uuid, quantity integer)
    group by x.product_id having count(*) > 1
  ) then
    raise exception 'Duplicate product IDs are not allowed' using errcode = '22023';
  end if;
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('product_id',x.product_id,'quantity',x.quantity) order by x.product_id)
    into v_canonical_items
  from pg_catalog.jsonb_to_recordset(p_items) x(product_id uuid, quantity integer);

  if pg_catalog.char_length(v_name) not between 2 and 160 then
    raise exception 'Customer name is invalid' using errcode = '22023';
  end if;
  if v_email is not null and (pg_catalog.char_length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    raise exception 'Customer email is invalid' using errcode = '22023';
  end if;
  if v_phone is null or v_phone !~ '^01[3-9][0-9]{8}$' then
    raise exception 'Customer phone is invalid' using errcode = '22023';
  end if;
  if p_shipping_address is null
     or pg_catalog.jsonb_typeof(p_shipping_address)<>'object'
     or p_shipping_address='{}'::jsonb
     or pg_catalog.octet_length(p_shipping_address::text)>4096
     or coalesce(pg_catalog.jsonb_typeof(p_shipping_address->'address'),'')<>'string'
     or pg_catalog.char_length(pg_catalog.btrim(p_shipping_address->>'address')) not between 5 and 500
     or coalesce(pg_catalog.jsonb_typeof(p_shipping_address->'city'),'')<>'string'
     or pg_catalog.char_length(pg_catalog.btrim(p_shipping_address->>'city')) not between 2 and 100
     or ((p_shipping_address ? 'instructions') and pg_catalog.jsonb_typeof(p_shipping_address->'instructions') not in ('string','null'))
     or pg_catalog.char_length(coalesce(p_shipping_address->>'instructions',''))>500 then
    raise exception 'Shipping address is invalid' using errcode = '22023';
  end if;
  if p_expected_items is null or pg_catalog.jsonb_typeof(p_expected_items)<>'array' or pg_catalog.jsonb_array_length(p_expected_items)<>v_input_count then
    raise exception 'Expected quote items are invalid' using errcode = '22023';
  end if;
  if p_checkout_payload is null or pg_catalog.jsonb_typeof(p_checkout_payload)<>'object' then
    raise exception 'Checkout idempotency payload is invalid' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text, 0));
  select * into v_existing from public.orders o where o.checkout_idempotency_key=p_idempotency_key;
  if found then
    if v_existing.checkout_payload_hash is distinct from pg_catalog.md5(p_checkout_payload::text) then
      raise exception 'Idempotency key reused with different checkout details' using errcode = '22023';
    end if;
    return pg_catalog.jsonb_build_object(
      'order_id',v_existing.id,'order_number',v_existing.order_number,
      'amount',pg_catalog.to_char(v_existing.total,'FM9999999990.00'),
      'currency','BDT','status',v_existing.status
    );
  end if;

  select coalesce(pg_catalog.array_agg(c.slug order by c.slug),array[]::text[])
    into v_locked_categories
  from pg_catalog.jsonb_to_recordset(v_canonical_items) x(product_id uuid,quantity integer)
  join public.products p on p.id=x.product_id
  join public.categories c on c.slug=p.category;
  perform c.slug from public.categories c where c.slug=any(v_locked_categories) order by c.slug for share of c;
  perform p.id from pg_catalog.jsonb_to_recordset(v_canonical_items) x(product_id uuid,quantity integer)
  join public.products p on p.id=x.product_id order by p.id for update of p;

  for v_product in
    select p.id,p.name,p.price,p.stock,p.active,p.category as category_slug,c.active as category_active,x.quantity,
           expected.expected_unit_price
    from pg_catalog.jsonb_to_recordset(v_canonical_items) x(product_id uuid,quantity integer)
    join public.products p on p.id=x.product_id
    join public.categories c on c.slug=p.category
    left join pg_catalog.jsonb_to_recordset(p_expected_items) expected(product_id uuid,quantity integer,expected_unit_price text)
      on expected.product_id=p.id and expected.quantity=x.quantity
    order by p.id
  loop
    v_matched_count := v_matched_count+1;
    if not v_product.active or not v_product.category_active or not (v_product.category_slug=any(v_locked_categories)) then
      raise exception 'Product unavailable' using errcode = 'P0001';
    end if;
    if v_product.expected_unit_price is null or v_product.price<>v_product.expected_unit_price::numeric(12,2) then
      raise exception 'Product price changed; refresh checkout' using errcode = 'P0001';
    end if;
    if v_product.stock<v_product.quantity then
      raise exception 'Insufficient stock' using errcode = 'P0001';
    end if;
    v_subtotal:=v_subtotal+(v_product.price*v_product.quantity);
  end loop;
  if v_matched_count<>v_input_count then raise exception 'Product unavailable' using errcode = 'P0001'; end if;

  v_order_sequence:=pg_catalog.nextval('public.checkout_order_number_seq');
  v_order_number:='ZT-'||pg_catalog.to_char(pg_catalog.clock_timestamp() at time zone 'UTC','YYYYMMDD')||'-'||pg_catalog.lpad(v_order_sequence::text,greatest(10,pg_catalog.char_length(v_order_sequence::text)),'0');
  insert into public.orders(order_number,customer_name,customer_email,customer_phone,shipping_address,subtotal,delivery_fee,total,payment_method,payment_status,status,checkout_idempotency_key,checkout_payload_hash)
  values(v_order_number,v_name,v_email,v_phone,p_shipping_address,v_subtotal,0,v_subtotal,'cod','unpaid','pending',p_idempotency_key,pg_catalog.md5(p_checkout_payload::text))
  returning id into v_order_id;

  update public.products p set stock=p.stock-x.quantity
  from pg_catalog.jsonb_to_recordset(v_canonical_items) x(product_id uuid,quantity integer) where p.id=x.product_id;
  insert into public.order_items(order_id,product_id,product_name,quantity,unit_price)
  select v_order_id,p.id,p.name,x.quantity,p.price
  from pg_catalog.jsonb_to_recordset(v_canonical_items) x(product_id uuid,quantity integer)
  join public.products p on p.id=x.product_id order by p.id;

  return pg_catalog.jsonb_build_object('order_id',v_order_id,'order_number',v_order_number,'amount',pg_catalog.to_char(v_subtotal,'FM9999999990.00'),'currency','BDT','status','pending');
end
$function$;

revoke all on function checkout_private.create_cod_checkout_order(jsonb,text,text,text,jsonb,uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function checkout_private.create_cod_checkout_order(jsonb,text,text,text,jsonb,uuid,jsonb,jsonb) to checkout_executor;


-- Keep COD inventory and payment state aligned with admin order transitions.
create or replace function checkout_private.handle_cod_order_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if old.payment_method = 'cod' and old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'Cancelled COD orders cannot be reopened' using errcode = '23514';
  end if;

  if old.payment_method = 'cod' and new.status = 'delivered' and old.status <> 'delivered' then
    new.payment_status := 'paid';
  end if;

  if old.payment_method = 'cod'
     and old.status <> 'cancelled'
     and old.status <> 'delivered'
     and new.status = 'cancelled'
     and old.payment_status = 'unpaid' then
    -- Restore reserved quantities exactly once when an unpaid COD order is cancelled.
    update public.products p
    set stock = p.stock + line.quantity
    from (
      select item.product_id, sum(item.quantity)::integer as quantity
      from public.order_items item
      where item.order_id = old.id and item.product_id is not null
      group by item.product_id
    ) line
    where p.id = line.product_id;
  end if;
  return new;
end
$function$;

revoke all on function checkout_private.handle_cod_order_status_change() from public, anon, authenticated;
drop trigger if exists orders_cod_status_change on public.orders;
create trigger orders_cod_status_change
before update of status on public.orders
for each row execute function checkout_private.handle_cod_order_status_change();

notify pgrst, 'reload schema';
commit;
