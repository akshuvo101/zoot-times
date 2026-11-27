-- Run on a disposable Supabase database after applying the COD checkout migration.
begin;

do $fixtures$
declare
  v_category text := 'cod-test-' || replace(gen_random_uuid()::text, '-', '');
  v_product uuid := gen_random_uuid();
  v_key uuid := gen_random_uuid();
  v_payload jsonb;
  v_result jsonb;
  v_retry jsonb;
  v_order_id uuid;
  v_second_key uuid := gen_random_uuid();
  v_second_result jsonb;
begin
  insert into public.categories(slug,name,short_name,active)
  values(v_category,'COD Test Category','COD Test',true);
  insert into public.products(id,name,slug,category,price,stock,active)
  values(v_product,'COD Test Product','cod-test-'||replace(v_product::text,'-',''),v_category,25.00,5,true);
  perform set_config('test.cod_product_id',v_product::text,true);
  perform set_config('test.cod_key',v_key::text,true);
  perform set_config('test.cod_second_key',v_second_key::text,true);
  v_payload:=jsonb_build_object(
    'customer_name','COD Test Customer','customer_email',null,
    'customer_phone','01712345678',
    'shipping_address',jsonb_build_object('address','House 10','city','Dhaka'),
    'items',jsonb_build_array(jsonb_build_object('product_id',v_product,'quantity',2))
  );
  perform set_config('test.cod_payload',v_payload::text,true);
end
$fixtures$;

set local role checkout_executor;

do $cod_tests$
declare
  v_product uuid := current_setting('test.cod_product_id')::uuid;
  v_key uuid := current_setting('test.cod_key')::uuid;
  v_payload jsonb := current_setting('test.cod_payload')::jsonb;
  v_result jsonb;
  v_retry jsonb;
begin
  v_result:=checkout_private.create_cod_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id',v_product,'quantity',2)),
    'COD Test Customer',null,'01712345678',
    '{"address":"House 10","city":"Dhaka"}'::jsonb,
    v_key,
    jsonb_build_array(jsonb_build_object('product_id',v_product,'quantity',2,'expected_unit_price','25.00')),
    v_payload
  );
  if v_result->>'amount' <> '50.00' or v_result->>'status' <> 'pending' then
    raise exception 'COD order did not return expected amount/status';
  end if;
  v_retry:=checkout_private.create_cod_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id',v_product,'quantity',2)),
    'COD Test Customer',null,'01712345678',
    '{"address":"House 10","city":"Dhaka"}'::jsonb,
    v_key,
    jsonb_build_array(jsonb_build_object('product_id',v_product,'quantity',2,'expected_unit_price','25.00')),
    v_payload
  );
  if v_retry->>'order_id' is distinct from v_result->>'order_id' then
    raise exception 'COD idempotent retry created a second order';
  end if;
  perform set_config('test.cod_order_id',v_result->>'order_id',true);
end
$cod_tests$;

reset role;
do $cod_admin_status_tests$
declare
  v_order_id uuid := current_setting('test.cod_order_id')::uuid;
  v_product uuid := current_setting('test.cod_product_id')::uuid;
  v_stock integer;
  v_payment_status text;
begin
  select stock into v_stock from public.products where id=v_product;
  if v_stock <> 3 then raise exception 'COD checkout did not reserve stock'; end if;
  update public.orders set status='cancelled' where id=v_order_id;
  select stock into v_stock from public.products where id=v_product;
  if v_stock <> 5 then raise exception 'Cancelling COD did not restore stock'; end if;
end
$cod_admin_status_tests$;

rollback;
