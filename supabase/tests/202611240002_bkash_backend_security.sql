-- Run only against a disposable database after Phase 1 and Phase 2 migrations.
-- No real bKash requests are made. All fixture changes are rolled back.
begin;

do $fixtures$
declare
  v_category_slug text := 'bkash-backend-test-' || replace(gen_random_uuid()::text, '-', '');
  v_product_id uuid := gen_random_uuid();
begin
  insert into public.categories (slug, name, short_name, active)
  values (v_category_slug, 'bKash Backend Test', 'Test', true);

  insert into public.products (
    id, name, slug, category, price, stock, active
  )
  values (
    v_product_id,
    'bKash Backend Fixture',
    'bkash-backend-test-' || replace(v_product_id::text, '-', ''),
    v_category_slug,
    51.25,
    4,
    true
  );

  perform set_config('test.bkash_backend_product_id', v_product_id::text, true);
  perform set_config('test.bkash_backend_idempotency_key', gen_random_uuid()::text, true);
end
$fixtures$;

set local role checkout_executor;

do $payment_flow$
declare
  v_product_id uuid := current_setting('test.bkash_backend_product_id')::uuid;
  v_idempotency_key uuid := current_setting('test.bkash_backend_idempotency_key')::uuid;
  v_checkout jsonb;
  v_started jsonb;
  v_attempt_id uuid;
  v_order_id uuid;
  v_order_number text;
  v_payment_id text := 'TEST-PAYMENT-' || replace(gen_random_uuid()::text, '-', '');
  v_transaction_id text := 'TEST-TRX-' || replace(gen_random_uuid()::text, '-', '');
  v_stock integer;
begin
  v_checkout := checkout_private.create_bkash_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 2)),
    'Test Customer',
    null,
    '+880 1234 567890',
    '{"line1":"1 Test Road","city":"Dhaka"}'::jsonb,
    v_idempotency_key
  );

  v_attempt_id := (v_checkout ->> 'payment_attempt_id')::uuid;
  v_order_id := (v_checkout ->> 'order_id')::uuid;
  v_order_number := v_checkout ->> 'order_number';
  v_started := checkout_private.start_bkash_payment_creation(v_attempt_id);

  if v_started ->> 'start_required' is distinct from 'true'
     or v_started ->> 'expected_amount' is distinct from '102.50' then
    raise exception 'Payment creation did not use the trusted order amount'
      using errcode = 'P0002';
  end if;

  perform checkout_private.record_bkash_payment_created(
    v_attempt_id,
    v_payment_id,
    'https://sandbox.payment.bkash.com/?paymentId=' || v_payment_id || '&hash=test-only',
    jsonb_build_object(
      'success', 'success-test-signature',
      'failure', 'failure-test-signature',
      'cancel', 'cancel-test-signature'
    )
  );

  if (checkout_private.claim_bkash_payment_execution(v_attempt_id, v_payment_id) ->> 'claimed')
       is distinct from 'true' then
    raise exception 'Payment execution could not be claimed'
      using errcode = 'P0002';
  end if;

  begin
    perform checkout_private.settle_bkash_payment(
      v_attempt_id, v_payment_id, v_transaction_id, '102.49', 'BDT', v_order_number
    );
    raise exception 'A payment with an incorrect amount was settled'
      using errcode = 'P0002';
  exception
    when sqlstate '23514' then null;
  end;

  begin
    perform checkout_private.settle_bkash_payment(
      v_attempt_id, v_payment_id, v_transaction_id, '102.50', 'USD', v_order_number
    );
    raise exception 'A payment with an incorrect currency was settled'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.settle_bkash_payment(
      v_attempt_id, 'OTHER-PAYMENT', v_transaction_id, '102.50', 'BDT', v_order_number
    );
    raise exception 'A different payment ID was settled'
      using errcode = 'P0002';
  exception
    when sqlstate '23514' then null;
  end;

  begin
    perform checkout_private.settle_bkash_payment(
      v_attempt_id, v_payment_id, v_transaction_id, '102.50', 'BDT', 'OTHER-INVOICE'
    );
    raise exception 'A different merchant invoice was settled'
      using errcode = 'P0002';
  exception
    when sqlstate '23514' then null;
  end;

  reset role;

  alter table public.payment_attempts disable trigger payment_attempts_guard_state;
  update public.payment_attempts
  set expires_at = now() - interval '1 minute'
  where id = v_attempt_id;
  alter table public.payment_attempts enable trigger payment_attempts_guard_state;

  update checkout_private.bkash_payment_state
  set provider_expires_at = now() - interval '6 minutes',
      execute_state = 'uncertain'
  where attempt_id = v_attempt_id;

  set local role checkout_executor;
  if checkout_private.expire_pending_bkash_attempts(10) <> 0 then
    raise exception 'The expiry worker released a payment with a bKash payment ID'
      using errcode = 'P0002';
  end if;

  perform checkout_private.settle_bkash_payment(
    v_attempt_id, v_payment_id, v_transaction_id, '102.50', 'BDT', v_order_number
  );
  perform checkout_private.settle_bkash_payment(
    v_attempt_id, v_payment_id, v_transaction_id, '102.50', 'BDT', v_order_number
  );

  reset role;

  if not exists (
    select 1
    from public.payment_attempts
    where id = v_attempt_id
      and status = 'succeeded'
      and bkash_transaction_id = v_transaction_id
  ) or not exists (
    select 1
    from public.orders
    where id = v_order_id
      and payment_method = 'bkash'
      and payment_status = 'paid'
  ) then
    raise exception 'Verified settlement did not atomically update the attempt and order'
      using errcode = 'P0002';
  end if;

  select stock into v_stock
  from public.products
  where id = v_product_id;
  if v_stock is distinct from 2 then
    raise exception 'Successful settlement did not preserve the reserved stock deduction'
      using errcode = 'P0002';
  end if;
end
$payment_flow$;

do $permission_checks$
begin
  if has_function_privilege(
       'anon',
       'checkout_private.settle_bkash_payment(uuid,text,text,text,text,text)',
       'EXECUTE'
     )
     or has_function_privilege(
       'authenticated',
       'checkout_private.settle_bkash_payment(uuid,text,text,text,text,text)',
       'EXECUTE'
     )
     or has_table_privilege('checkout_executor', 'checkout_private.bkash_payment_state', 'SELECT')
     or has_table_privilege('checkout_executor', 'checkout_private.checkout_rate_windows', 'INSERT') then
    raise exception 'Payment settlement or private state permissions are too broad'
      using errcode = 'P0002';
  end if;
end
$permission_checks$;

set local role anon;

do $public_denial$
begin
  begin
    perform checkout_private.settle_bkash_payment(
      gen_random_uuid(), 'fake', 'fake', '1.00', 'BDT', 'fake'
    );
    raise exception 'Anonymous API role could execute settlement'
      using errcode = 'P0002';
  exception
    when insufficient_privilege then null;
  end;
end
$public_denial$;

reset role;
rollback;
