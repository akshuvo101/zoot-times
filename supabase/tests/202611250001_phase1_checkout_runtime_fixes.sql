-- Run only against a disposable database after applying migrations
-- 202611230001 through 202611250001. All fixture changes are rolled back.
begin;

do $fixtures$
declare
  v_category_slug text := 'phase1-fix-test-' || replace(gen_random_uuid()::text, '-', '');
  v_product_id uuid := gen_random_uuid();
begin
  insert into public.categories (slug, name, short_name, active)
  values (v_category_slug, 'Phase 1 Fix Test', 'Test', true);

  insert into public.products (
    id, name, slug, category, price, stock, active
  )
  values (
    v_product_id,
    'Phase 1 Fix Fixture',
    'phase1-fix-' || replace(v_product_id::text, '-', ''),
    v_category_slug,
    51.25,
    10,
    true
  );

  perform set_config('test.phase1_product_id', v_product_id::text, true);
  perform set_config('test.phase1_idempotency_key', gen_random_uuid()::text, true);
  perform set_config('test.phase1_creating_key', gen_random_uuid()::text, true);
  perform set_config('test.phase1_ready_retry_key', gen_random_uuid()::text, true);
end
$fixtures$;

set local role checkout_executor;

do $phase1_tests$
declare
  v_product_id uuid := current_setting('test.phase1_product_id')::uuid;
  v_idempotency_key uuid := current_setting('test.phase1_idempotency_key')::uuid;
  v_creating_key uuid := current_setting('test.phase1_creating_key')::uuid;
  v_ready_retry_key uuid := current_setting('test.phase1_ready_retry_key')::uuid;
  v_checkout jsonb;
  v_attempt_id uuid;
  v_order_id uuid;
  v_retry jsonb;
  v_payment_id text := 'PHASE1-PAY-' || replace(gen_random_uuid()::text, '-', '');
  v_prod_attempt_id uuid;
  v_prod_payment_id text := 'PHASE1-PROD-PAY-' || replace(gen_random_uuid()::text, '-', '');
  v_prod_pay2_id text := 'PHASE1-PROD2-PAY-' || replace(gen_random_uuid()::text, '-', '');
  v_creating_attempt_id uuid;
  v_creating_order_id uuid;
  v_ready_retry_attempt_id uuid;
  v_ready_retry_order_id uuid;
  v_ready_batch_attempt_id uuid;
  v_ready_batch_order_id uuid;
  v_expired_count integer;
begin
  -- 1. Matching expected prices succeed.
  v_checkout := checkout_private.create_bkash_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 2)),
    'Test Customer',
    null,
    '+8801712345678',
    '{"address":"1 Test Road","city":"Dhaka"}'::jsonb,
    v_idempotency_key,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id,
      'quantity', 2,
      'expected_unit_price', '51.25'
    ))
  );

  if (v_checkout ->> 'amount')::numeric is distinct from 102.50
     or v_checkout ->> 'status' is distinct from 'pending' then
    raise exception 'Expected matching price checkout to succeed'
      using errcode = 'P0002';
  end if;

  v_attempt_id := (v_checkout ->> 'payment_attempt_id')::uuid;
  v_order_id := (v_checkout ->> 'order_id')::uuid;
  perform set_config('test.phase1_attempt_id', v_attempt_id::text, true);
  perform set_config('test.phase1_order_id', v_order_id::text, true);

  -- 2. Price mismatch must raise P0001 and roll back order/stock changes.
  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
      'Test Customer',
      null,
      '+8801712345678',
      '{"address":"1 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid(),
      jsonb_build_array(jsonb_build_object(
        'product_id', v_product_id,
        'quantity', 1,
        'expected_unit_price', '51.24'
      ))
    );
    raise exception 'Price mismatch was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate 'P0001' then null;
  end;

  -- Non-array p_expected_items inputs must deterministically raise 22023.
  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
      'Test Customer',
      null,
      '+8801712345678',
      '{"address":"1 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid(),
      '{}'::jsonb
    );
    raise exception 'Object p_expected_items was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
      'Test Customer',
      null,
      '+8801712345678',
      '{"address":"1 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid(),
      '123'::jsonb
    );
    raise exception 'Numeric scalar p_expected_items was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
      'Test Customer',
      null,
      '+8801712345678',
      '{"address":"1 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid(),
      '"invalid"'::jsonb
    );
    raise exception 'String scalar p_expected_items was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  -- Array length mismatch and quantity mismatch must raise 22023.
  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
      'Test Customer',
      null,
      '+8801712345678',
      '{"address":"1 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid(),
      '[]'::jsonb
    );
    raise exception 'Wrong-length p_expected_items was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
      'Test Customer',
      null,
      '+8801712345678',
      '{"address":"1 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid(),
      jsonb_build_array(jsonb_build_object(
        'product_id', v_product_id,
        'quantity', 2,
        'expected_unit_price', '51.25'
      ))
    );
    raise exception 'Mismatched expected quantity was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  -- 3. Start bKash payment creation and test URL allowlist rejections.
  perform checkout_private.start_bkash_payment_creation(v_attempt_id);

  begin
    perform checkout_private.record_bkash_payment_created(
      v_attempt_id,
      v_payment_id,
      'https://attacker.example/pay',
      jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
    );
    raise exception 'Arbitrary HTTPS checkout URL was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.record_bkash_payment_created(
      v_attempt_id,
      v_payment_id,
      'http://sandbox.payment.bkash.com/pay',
      jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
    );
    raise exception 'Non-HTTPS checkout URL was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.record_bkash_payment_created(
      v_attempt_id,
      v_payment_id,
      'https://sandbox.payment.bkash.com.evil.com/pay',
      jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
    );
    raise exception 'Subdomain-spoofed checkout URL was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.record_bkash_payment_created(
      v_attempt_id,
      v_payment_id,
      'https://sandbox.payment.bkash.com:443/pay',
      jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
    );
    raise exception 'Port-suffixed sandbox checkout URL was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.record_bkash_payment_created(
      v_attempt_id,
      v_payment_id,
      'https://shop.bkash.com:443/pay',
      jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
    );
    raise exception 'Port-suffixed production checkout URL was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.record_bkash_payment_created(
      v_attempt_id,
      v_payment_id,
      'https://user@sandbox.payment.bkash.com/pay',
      jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
    );
    raise exception 'Userinfo-spoofed checkout URL was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.record_bkash_payment_created(
      v_attempt_id,
      v_payment_id,
      'https://sandbox.payment.bkash.com@attacker.example/pay',
      jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
    );
    raise exception 'Userinfo-based external host URL was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.record_bkash_payment_created(
      v_attempt_id,
      v_payment_id,
      'https://sandbox-payment.bkash.com/pay',
      jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
    );
    raise exception 'Lookalike domain URL was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform checkout_private.record_bkash_payment_created(
      v_attempt_id,
      v_payment_id,
      'https://bkash-payment.com/pay',
      jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
    );
    raise exception 'Lookalike third-party domain URL was accepted'
      using errcode = 'P0002';
  exception
    when sqlstate '22023' then null;
  end;

  perform checkout_private.record_bkash_payment_created(
    v_attempt_id,
    v_payment_id,
    'https://sandbox.payment.bkash.com/?paymentId=' || v_payment_id,
    jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
  );

  -- Production bKash hosts must also be accepted.
  v_prod_attempt_id := (
    checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
      'Prod Test Customer',
      null,
      '+8801712345678',
      '{"address":"2 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid(),
      jsonb_build_array(jsonb_build_object(
        'product_id', v_product_id,
        'quantity', 1,
        'expected_unit_price', '51.25'
      ))
    ) ->> 'payment_attempt_id'
  )::uuid;
  perform checkout_private.start_bkash_payment_creation(v_prod_attempt_id);
  perform checkout_private.record_bkash_payment_created(
    v_prod_attempt_id,
    v_prod_payment_id,
    'https://shop.bkash.com/?paymentId=' || v_prod_payment_id,
    jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
  );

  v_prod_attempt_id := (
    checkout_private.create_bkash_checkout_order(
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
      'Prod Test Customer 2',
      null,
      '+8801712345678',
      '{"address":"3 Test Road","city":"Dhaka"}'::jsonb,
      gen_random_uuid(),
      jsonb_build_array(jsonb_build_object(
        'product_id', v_product_id,
        'quantity', 1,
        'expected_unit_price', '51.25'
      ))
    ) ->> 'payment_attempt_id'
  )::uuid;
  perform checkout_private.start_bkash_payment_creation(v_prod_attempt_id);
  perform checkout_private.record_bkash_payment_created(
    v_prod_attempt_id,
    v_prod_pay2_id,
    'https://payment.bkash.com/?paymentId=' || v_prod_pay2_id,
    jsonb_build_object('success', 's', 'failure', 'f', 'cancel', 'c')
  );

  -- 4a. Expired attempt with create_state = 'creating' and NO bkash_payment_id
  --     must NOT be released by batch expiration or idempotent retry.
  v_checkout := checkout_private.create_bkash_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
    'Creating State Customer',
    null,
    '+8801712345678',
    '{"address":"4 Test Road","city":"Dhaka"}'::jsonb,
    v_creating_key,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id,
      'quantity', 1,
      'expected_unit_price', '51.25'
    ))
  );
  v_creating_attempt_id := (v_checkout ->> 'payment_attempt_id')::uuid;
  v_creating_order_id := (v_checkout ->> 'order_id')::uuid;
  perform set_config('test.phase1_creating_attempt_id', v_creating_attempt_id::text, true);
  perform set_config('test.phase1_creating_order_id', v_creating_order_id::text, true);
  perform checkout_private.start_bkash_payment_creation(v_creating_attempt_id);

  -- 4b. Expired attempt with create_state = 'ready' and NO bkash_payment_id
  --     SHOULD release stock on idempotent retry.
  v_checkout := checkout_private.create_bkash_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
    'Ready Retry Customer',
    null,
    '+8801712345678',
    '{"address":"5 Test Road","city":"Dhaka"}'::jsonb,
    v_ready_retry_key,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id,
      'quantity', 1,
      'expected_unit_price', '51.25'
    ))
  );
  v_ready_retry_attempt_id := (v_checkout ->> 'payment_attempt_id')::uuid;
  v_ready_retry_order_id := (v_checkout ->> 'order_id')::uuid;
  perform set_config('test.phase1_ready_retry_attempt_id', v_ready_retry_attempt_id::text, true);
  perform set_config('test.phase1_ready_retry_order_id', v_ready_retry_order_id::text, true);

  -- 4c. Expired attempt with create_state = 'ready' and NO bkash_payment_id
  --     SHOULD release stock via expire_pending_bkash_attempts.
  v_checkout := checkout_private.create_bkash_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
    'Ready Batch Customer',
    null,
    '+8801712345678',
    '{"address":"6 Test Road","city":"Dhaka"}'::jsonb,
    gen_random_uuid(),
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id,
      'quantity', 1,
      'expected_unit_price', '51.25'
    ))
  );
  v_ready_batch_attempt_id := (v_checkout ->> 'payment_attempt_id')::uuid;
  v_ready_batch_order_id := (v_checkout ->> 'order_id')::uuid;
  perform set_config('test.phase1_ready_batch_attempt_id', v_ready_batch_attempt_id::text, true);
  perform set_config('test.phase1_ready_batch_order_id', v_ready_batch_order_id::text, true);

  -- Backdate expires_at on active (v_attempt_id), creating, and ready_retry attempts.
  reset role;
  alter table public.payment_attempts disable trigger payment_attempts_guard_state;
  update public.payment_attempts
  set expires_at = pg_catalog.clock_timestamp() - interval '1 minute'
  where id in (v_attempt_id, v_creating_attempt_id, v_ready_retry_attempt_id);
  alter table public.payment_attempts enable trigger payment_attempts_guard_state;

  set local role checkout_executor;

  -- Retry active attempt with bkash_payment_id: MUST stay pending.
  v_retry := checkout_private.create_bkash_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 2)),
    'Test Customer',
    null,
    '+8801712345678',
    '{"address":"1 Test Road","city":"Dhaka"}'::jsonb,
    v_idempotency_key,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id,
      'quantity', 2,
      'expected_unit_price', '51.25'
    ))
  );
  if v_retry ->> 'payment_attempt_id' is distinct from v_attempt_id::text
     or v_retry ->> 'status' is distinct from 'pending' then
    raise exception 'Active payment attempt was improperly expired on idempotent retry'
      using errcode = 'P0002';
  end if;

  -- Retry creating attempt with no bkash_payment_id: MUST stay pending.
  v_retry := checkout_private.create_bkash_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
    'Creating State Customer',
    null,
    '+8801712345678',
    '{"address":"4 Test Road","city":"Dhaka"}'::jsonb,
    v_creating_key,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id,
      'quantity', 1,
      'expected_unit_price', '51.25'
    ))
  );
  if v_retry ->> 'payment_attempt_id' is distinct from v_creating_attempt_id::text
     or v_retry ->> 'status' is distinct from 'pending' then
    raise exception 'Creating payment attempt was improperly expired on idempotent retry'
      using errcode = 'P0002';
  end if;

  -- Retry ready attempt with no bkash_payment_id: MUST expire and release stock.
  v_retry := checkout_private.create_bkash_checkout_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1)),
    'Ready Retry Customer',
    null,
    '+8801712345678',
    '{"address":"5 Test Road","city":"Dhaka"}'::jsonb,
    v_ready_retry_key,
    jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id,
      'quantity', 1,
      'expected_unit_price', '51.25'
    ))
  );
  if v_retry ->> 'payment_attempt_id' is distinct from v_ready_retry_attempt_id::text
     or v_retry ->> 'status' is distinct from 'expired' then
    raise exception 'Overdue ready attempt was not expired on idempotent retry'
      using errcode = 'P0002';
  end if;

  -- Now backdate v_ready_batch_attempt_id and run batch expiry:
  -- only v_ready_batch_attempt_id should expire (count = 1); creating & active stay pending.
  reset role;
  alter table public.payment_attempts disable trigger payment_attempts_guard_state;
  update public.payment_attempts
  set expires_at = pg_catalog.clock_timestamp() - interval '1 minute'
  where id = v_ready_batch_attempt_id;
  alter table public.payment_attempts enable trigger payment_attempts_guard_state;

  set local role checkout_executor;
  v_expired_count := checkout_private.expire_pending_bkash_attempts(100);
  if v_expired_count is distinct from 1 then
    raise exception 'Expected exactly 1 overdue ready attempt to expire, got %', v_expired_count
      using errcode = 'P0002';
  end if;
end
$phase1_tests$;

reset role;

do $state_and_permission_assertions$
declare
  v_product_id uuid := current_setting('test.phase1_product_id')::uuid;
  v_attempt_id uuid := current_setting('test.phase1_attempt_id')::uuid;
  v_order_id uuid := current_setting('test.phase1_order_id')::uuid;
  v_creating_attempt_id uuid := current_setting('test.phase1_creating_attempt_id')::uuid;
  v_creating_order_id uuid := current_setting('test.phase1_creating_order_id')::uuid;
  v_ready_retry_attempt_id uuid := current_setting('test.phase1_ready_retry_attempt_id')::uuid;
  v_ready_retry_order_id uuid := current_setting('test.phase1_ready_retry_order_id')::uuid;
  v_ready_batch_attempt_id uuid := current_setting('test.phase1_ready_batch_attempt_id')::uuid;
  v_ready_batch_order_id uuid := current_setting('test.phase1_ready_batch_order_id')::uuid;
  v_stock integer;
  v_order_count integer;
begin
  -- Stock started at 10; 2 + 1 + 1 + 1 = 5 active reserved; 1 + 1 released = 5 remaining.
  select stock into v_stock
  from public.products
  where id = v_product_id;

  if v_stock is distinct from 5 then
    raise exception 'Stock reservation count mismatch: expected 5, got %', v_stock
      using errcode = 'P0002';
  end if;

  select count(*) into v_order_count
  from public.order_items
  where product_id = v_product_id;

  if v_order_count is distinct from 6 then
    raise exception 'Expected exactly 6 committed order_items, got %', v_order_count
      using errcode = 'P0002';
  end if;

  -- Active attempt with bKash payment ID and 'creating' attempt remain pending.
  if not exists (
    select 1
    from public.payment_attempts
    where id = v_attempt_id
      and status = 'pending'
  ) or not exists (
    select 1
    from public.orders
    where id = v_order_id
      and payment_status = 'pending'
      and status = 'pending'
  ) or not exists (
    select 1
    from public.payment_attempts
    where id = v_creating_attempt_id
      and status = 'pending'
  ) or not exists (
    select 1
    from public.orders
    where id = v_creating_order_id
      and payment_status = 'pending'
      and status = 'pending'
  ) then
    raise exception 'Active or creating attempt/order did not remain pending'
      using errcode = 'P0002';
  end if;

  -- Both overdue 'ready' attempts reached 'expired' and orders cancelled/failed.
  if not exists (
    select 1
    from public.payment_attempts
    where id = v_ready_retry_attempt_id
      and status = 'expired'
  ) or not exists (
    select 1
    from public.orders
    where id = v_ready_retry_order_id
      and payment_status = 'failed'
      and status = 'cancelled'
  ) or not exists (
    select 1
    from public.payment_attempts
    where id = v_ready_batch_attempt_id
      and status = 'expired'
  ) or not exists (
    select 1
    from public.orders
    where id = v_ready_batch_order_id
      and payment_status = 'failed'
      and status = 'cancelled'
  ) then
    raise exception 'Overdue ready attempt/order did not transition to expired/failed/cancelled'
      using errcode = 'P0002';
  end if;

  -- Old 6-argument overload must not exist.
  if exists (
    select 1
    from pg_catalog.pg_proc as proc
    join pg_catalog.pg_namespace as ns on ns.oid = proc.pronamespace
    where ns.nspname = 'checkout_private'
      and proc.proname = 'create_bkash_checkout_order'
      and proc.pronargs = 6
  ) then
    raise exception 'Old 6-argument create_bkash_checkout_order overload still exists'
      using errcode = 'P0002';
  end if;

  -- Schema isolation checks from 202611240001.
  if not has_schema_privilege('checkout_executor', 'checkout_private', 'USAGE')
     or has_schema_privilege('checkout_executor', 'checkout_private', 'CREATE')
     or has_schema_privilege('checkout_executor', 'public', 'USAGE')
     or has_schema_privilege('anon', 'checkout_private', 'USAGE')
     or has_schema_privilege('authenticated', 'checkout_private', 'USAGE') then
    raise exception 'Schema isolation privileges for checkout_private/public are misconfigured'
      using errcode = 'P0002';
  end if;

  -- Untrusted roles must have zero EXECUTE privileges on checkout_private RPCs.
  if has_function_privilege(
       'anon',
       'checkout_private.create_bkash_checkout_order(jsonb,text,text,text,jsonb,uuid,jsonb)',
       'EXECUTE'
     )
     or has_function_privilege(
       'authenticated',
       'checkout_private.create_bkash_checkout_order(jsonb,text,text,text,jsonb,uuid,jsonb)',
       'EXECUTE'
     )
     or has_function_privilege(
       'anon',
       'checkout_private.record_bkash_payment_created(uuid,text,text,jsonb)',
       'EXECUTE'
     )
     or has_function_privilege(
       'authenticated',
       'checkout_private.record_bkash_payment_created(uuid,text,text,jsonb)',
       'EXECUTE'
     ) then
    raise exception 'Untrusted API roles can execute checkout_private RPCs'
      using errcode = 'P0002';
  end if;

  -- checkout_executor must retain its exact intended RPC EXECUTE grants from
  -- 202611240001 and 202611240002, no execute on internal functions, and no direct
  -- table/sequence privileges.
  if not has_function_privilege('checkout_executor', 'checkout_private.create_bkash_checkout_order(jsonb,text,text,text,jsonb,uuid,jsonb)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.expire_pending_bkash_attempts(integer)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.start_bkash_payment_creation(uuid)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.record_bkash_payment_created(uuid,text,text,jsonb)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.mark_bkash_payment_create_uncertain(uuid)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.fail_bkash_payment_creation(uuid)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.lookup_bkash_payment(text)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.claim_bkash_payment_execution(uuid,text)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.mark_bkash_payment_execution_uncertain(uuid,text)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.settle_bkash_payment(uuid,text,text,text,text,text)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.release_verified_bkash_attempt(uuid,text,text)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.claim_bkash_attempts_for_reconciliation(integer)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.defer_bkash_reconciliation(uuid,text)', 'EXECUTE')
     or not has_function_privilege('checkout_executor', 'checkout_private.consume_checkout_rate_limit(text,integer,integer)', 'EXECUTE')
     or has_function_privilege('checkout_executor', 'checkout_private.release_bkash_checkout_reservation(uuid,text)', 'EXECUTE')
     or has_function_privilege('checkout_executor', 'checkout_private.guard_bkash_payment_attempt_update()', 'EXECUTE')
     or has_function_privilege('checkout_executor', 'checkout_private.create_bkash_payment_state()', 'EXECUTE')
     or has_table_privilege('checkout_executor', 'public.orders', 'SELECT')
     or has_table_privilege('checkout_executor', 'public.orders', 'INSERT')
     or has_table_privilege('checkout_executor', 'public.order_items', 'SELECT')
     or has_table_privilege('checkout_executor', 'public.products', 'SELECT')
     or has_table_privilege('checkout_executor', 'public.products', 'UPDATE')
     or has_table_privilege('checkout_executor', 'public.categories', 'SELECT')
     or has_table_privilege('checkout_executor', 'public.profiles', 'SELECT')
     or has_table_privilege('checkout_executor', 'public.payment_attempts', 'SELECT')
     or has_table_privilege('checkout_executor', 'checkout_private.bkash_payment_state', 'SELECT')
     or has_table_privilege('checkout_executor', 'checkout_private.checkout_rate_windows', 'INSERT')
     or has_sequence_privilege('checkout_executor', 'public.checkout_order_number_seq', 'USAGE') then
    raise exception 'checkout_executor privileges drifted from least-privilege boundary'
      using errcode = 'P0002';
  end if;
end
$state_and_permission_assertions$;

set local role anon;

do $anon_denial$
begin
  begin
    perform checkout_private.create_bkash_checkout_order(
      '[]'::jsonb,
      'Anon',
      null,
      null,
      '{"city":"Dhaka"}'::jsonb,
      gen_random_uuid(),
      null
    );
    raise exception 'Anonymous role could execute create_bkash_checkout_order'
      using errcode = 'P0002';
  exception
    when insufficient_privilege then null;
  end;

  begin
    perform checkout_private.record_bkash_payment_created(
      gen_random_uuid(),
      'fake',
      'https://sandbox.payment.bkash.com/pay',
      '{"success":"s","failure":"f","cancel":"c"}'::jsonb
    );
    raise exception 'Anonymous role could execute record_bkash_payment_created'
      using errcode = 'P0002';
  exception
    when insufficient_privilege then null;
  end;
end
$anon_denial$;

reset role;
set local role authenticated;

do $authenticated_denial$
begin
  begin
    perform checkout_private.create_bkash_checkout_order(
      '[]'::jsonb,
      'Auth',
      null,
      null,
      '{"city":"Dhaka"}'::jsonb,
      gen_random_uuid(),
      null
    );
    raise exception 'Authenticated role could execute create_bkash_checkout_order'
      using errcode = 'P0002';
  exception
    when insufficient_privilege then null;
  end;
end
$authenticated_denial$;

reset role;
rollback;
