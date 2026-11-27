-- Run only against a disposable database after all migrations.
-- The transaction is rolled back; sequence values are not transactional.
begin;

do $fixtures$
declare
  v_category_slug text := 'payment-test-' || replace(gen_random_uuid()::text, '-', '');
  v_product_id uuid := gen_random_uuid();
  v_low_stock_product_id uuid := gen_random_uuid();
  v_inactive_product_id uuid := gen_random_uuid();
  v_legacy_order_id uuid;
begin
  insert into public.categories (slug, name, short_name, active)
  values (v_category_slug, 'Payment Test', 'Test', true);

  insert into public.products (
    id, name, slug, category, price, stock, active
  )
  values
    (v_product_id, 'Payment Fixture', 'payment-fixture-' || replace(v_product_id::text, '-', ''), v_category_slug, 12.50, 5, true),
    (v_low_stock_product_id, 'Low Stock Fixture', 'payment-low-stock-' || replace(v_low_stock_product_id::text, '-', ''), v_category_slug, 3.00, 1, true),
    (v_inactive_product_id, 'Inactive Fixture', 'payment-inactive-' || replace(v_inactive_product_id::text, '-', ''), v_category_slug, 3.00, 5, false);

  insert into public.orders (
    order_number,
    customer_name,
    shipping_address,
    subtotal,
    delivery_fee,
    total,
    payment_method,
    payment_status,
    status
  )
  values (
    'LEGACY-' || replace(gen_random_uuid()::text, '-', ''),
    'Legacy COD order',
    '{"city":"Dhaka"}'::jsonb,
    20,
    0,
    20,
    'cod',
    'paid',
    'delivered'
  )
  returning id into v_legacy_order_id;

  perform set_config('test.payment_product_id', v_product_id::text, true);
  perform set_config('test.payment_low_stock_product_id', v_low_stock_product_id::text, true);
  perform set_config('test.payment_inactive_product_id', v_inactive_product_id::text, true);
  perform set_config('test.payment_idempotency_key', gen_random_uuid()::text, true);
  perform set_config('test.legacy_order_id', v_legacy_order_id::text, true);
end
$fixtures$;

set local role checkout_executor;

do $checkout_tests$
declare
  v_product_id uuid := current_setting('test.payment_product_id')::uuid;
  v_low_stock_product_id uuid := current_setting('test.payment_low_stock_product_id')::uuid;
  v_inactive_product_id uuid := current_setting('test.payment_inactive_product_id')::uuid;
  v_idempotency_key uuid := current_setting('test.payment_idempotency_key')::uuid;
  v_result jsonb;
  v_duplicate jsonb;
begin
  v_result := checkout_private.create_bkash_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 2)),
    'Test Customer',
    null,
    '+880 1234 567890',
    '{"line1":"1 Test Road","city":"Dhaka"}'::jsonb,
    v_idempotency_key
  );

  if (v_result ->> 'amount')::numeric is distinct from 25.00
     or v_result ->> 'currency' is distinct from 'BDT'
     or v_result ->> 'status' is distinct from 'pending' then
    raise exception 'Valid checkout returned incorrect amount, currency, or status'
      using errcode = 'P0002';
  end if;

  perform set_config('test.payment_attempt_id', v_result ->> 'payment_attempt_id', true);
  perform set_config('test.payment_order_id', v_result ->> 'order_id', true);

  v_duplicate := checkout_private.create_bkash_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 2)),
    'Test Customer',
    null,
    '+880 1234 567890',
    '{"city":"Dhaka","line1":"1 Test Road"}'::jsonb,
    v_idempotency_key
  );

  if v_duplicate ->> 'payment_attempt_id' is distinct from v_result ->> 'payment_attempt_id'
     or v_duplicate ->> 'order_id' is distinct from v_result ->> 'order_id' then
    raise exception 'Idempotent retry created a different order or attempt'
      using errcode = 'P0002';
  end if;

  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 3)),
      'Test Customer',
      null,
      '+880 1234 567890',
      '{"line1":"1 Test Road","city":"Dhaka"}'::jsonb,
      v_idempotency_key
    );
    raise exception 'A reused idempotency key accepted a different checkout'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', gen_random_uuid(), 'quantity', 1)),
      'Test Customer',
      null,
      '+880 1234 567890',
      '{"line1":"1 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid()
    );
    raise exception 'An unknown product was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate 'P0001' then null;
  end;

  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_inactive_product_id, 'quantity', 1)),
      'Test Customer',
      null,
      '+880 1234 567890',
      '{"line1":"1 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid()
    );
    raise exception 'An inactive product was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate 'P0001' then null;
  end;

  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_low_stock_product_id, 'quantity', 2)),
      'Test Customer',
      null,
      '+880 1234 567890',
      '{"line1":"1 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid()
    );
    raise exception 'Insufficient stock was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate 'P0001' then null;
  end;

  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(
        jsonb_build_object('product_id', v_product_id, 'quantity', 1),
        jsonb_build_object('product_id', v_product_id, 'quantity', 1)
      ),
      'Test Customer',
      null,
      '+880 1234 567890',
      '{"line1":"1 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid()
    );
    raise exception 'Duplicate product lines were accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

end
$checkout_tests$;

reset role;

alter table public.payment_attempts disable trigger payment_attempts_guard_state;
update public.payment_attempts
set expires_at = clock_timestamp() - interval '1 second'
where id = current_setting('test.payment_attempt_id')::uuid;
alter table public.payment_attempts enable trigger payment_attempts_guard_state;

set local role checkout_executor;

do $expiration_tests$
declare
  v_attempt_id uuid := current_setting('test.payment_attempt_id')::uuid;
  v_expired_count integer;
begin
  v_expired_count := checkout_private.expire_pending_bkash_attempts(10);
  if v_expired_count <> 1 then
    raise exception 'Expired attempt was not released'
      using errcode = 'P0002';
  end if;

  if checkout_private.release_bkash_checkout_reservation(v_attempt_id, 'failed') then
    raise exception 'A released reservation was released a second time'
      using errcode = 'P0002';
  end if;

  if checkout_private.expire_pending_bkash_attempts(10) <> 0 then
    raise exception 'A terminal attempt was expired a second time'
      using errcode = 'P0002';
  end if;
end
$expiration_tests$;

reset role;

do $owner_assertions$
declare
  v_product_id uuid := current_setting('test.payment_product_id')::uuid;
  v_order_id uuid := current_setting('test.payment_order_id')::uuid;
  v_legacy_order_id uuid := current_setting('test.legacy_order_id')::uuid;
  v_stock integer;
begin
  select stock into v_stock
  from public.products
  where id = v_product_id;

  if v_stock is distinct from 5 then
    raise exception 'Expired reservation did not restore stock exactly once'
      using errcode = 'P0002';
  end if;

  if not exists (
    select 1
    from public.orders
    where id = v_order_id
      and payment_method = 'bkash'
      and payment_status = 'failed'
      and status = 'cancelled'
  ) then
    raise exception 'Expired checkout order did not reach its expected terminal state'
      using errcode = 'P0002';
  end if;

  if not exists (
    select 1
    from public.orders
    where id = v_legacy_order_id
      and payment_method = 'cod'
      and payment_status = 'paid'
      and status = 'delivered'
  ) then
    raise exception 'Historical COD order values were changed'
      using errcode = 'P0002';
  end if;

  if not has_column_privilege('authenticated', 'public.orders', 'status', 'UPDATE')
     or has_column_privilege('authenticated', 'public.orders', 'payment_status', 'UPDATE')
     or has_table_privilege('authenticated', 'public.orders', 'DELETE')
     or has_table_privilege('authenticated', 'public.order_items', 'INSERT')
     or has_table_privilege('authenticated', 'public.order_items', 'UPDATE')
     or has_table_privilege('authenticated', 'public.order_items', 'DELETE') then
    raise exception 'Owner order-status permissions are not correctly restricted'
      using errcode = 'P0002';
  end if;
end
$owner_assertions$;

set local role anon;

do $public_access_tests$
begin
  begin
    perform count(*) from public.payment_attempts;
    raise exception 'Anonymous API role could read private payment attempts'
      using errcode = 'P0002';
  exception
    when insufficient_privilege then null;
  end;

  begin
    update public.orders set payment_status = 'paid' where false;
    raise exception 'Anonymous API role could update payment status'
      using errcode = 'P0002';
  exception
    when insufficient_privilege then null;
  end;

  begin
    update public.payment_attempts set status = 'succeeded' where false;
    raise exception 'Anonymous API role could update a payment attempt'
      using errcode = 'P0002';
  exception
    when insufficient_privilege then null;
  end;

  begin
    perform checkout_private.create_bkash_checkout_order(
      '[]'::jsonb,
      'Test Customer',
      null,
      null,
      '{"city":"Dhaka"}'::jsonb,
      gen_random_uuid()
    );
    raise exception 'Anonymous API role could execute the checkout function directly'
      using errcode = 'P0002';
  exception
    when insufficient_privilege then null;
  end;
end
$public_access_tests$;

reset role;

set local role authenticated;

do $authenticated_access_tests$
begin
  begin
    update public.orders set payment_status = 'paid' where false;
    raise exception 'Authenticated API role could update payment status'
      using errcode = 'P0002';
  exception
    when insufficient_privilege then null;
  end;
end
$authenticated_access_tests$;

rollback;
