-- Server-only bKash payment workflow operations for the v1.2.0-beta backend.
-- Apply after 202611240001_bkash_payment_foundation.sql.
-- This migration is not applied automatically and does not change historical orders.

do $role_check$
declare
  v_role pg_catalog.pg_roles%rowtype;
begin
  select *
    into v_role
  from pg_catalog.pg_roles
  where rolname = 'checkout_executor';

  if not found then
    raise exception 'checkout_executor is missing; apply the Phase 1 migration first';
  end if;

  if v_role.rolsuper or v_role.rolbypassrls or v_role.rolcanlogin then
    raise exception 'checkout_executor has unsafe role attributes; inspect it before continuing';
  end if;
end
$role_check$;

create table checkout_private.bkash_payment_state (
  attempt_id uuid primary key
    references public.payment_attempts(id) on delete cascade,
  create_state text not null default 'ready'
    check (create_state in ('ready', 'creating', 'created', 'uncertain', 'failed')),
  execute_state text not null default 'ready'
    check (execute_state in ('ready', 'executing', 'uncertain', 'completed', 'closed')),
  checkout_url text,
  callback_signatures jsonb not null default '{}'::jsonb
    check (jsonb_typeof(callback_signatures) = 'object'),
  provider_expires_at timestamptz,
  reconcile_lease_until timestamptz,
  last_reconciled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (checkout_url is null or char_length(checkout_url) <= 4096)
);

comment on table checkout_private.bkash_payment_state is
  'Private bKash checkout URL, callback correlation, execution and reconciliation state. Never store bKash auth tokens here.';

revoke all on checkout_private.bkash_payment_state from public, anon, authenticated, checkout_executor;

insert into checkout_private.bkash_payment_state (
  attempt_id,
  create_state,
  execute_state,
  provider_expires_at
)
select attempt.id,
       case when attempt.bkash_payment_id is null then 'ready' else 'created' end,
       case when attempt.status = 'succeeded' then 'completed' else 'ready' end,
       case
         when attempt.bkash_payment_id is not null
           then attempt.created_at + interval '24 hours'
         else null
       end
from public.payment_attempts as attempt
on conflict (attempt_id) do nothing;

create or replace function checkout_private.create_bkash_payment_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into checkout_private.bkash_payment_state (attempt_id)
  values (new.id);
  return new;
end
$function$;

revoke all on function checkout_private.create_bkash_payment_state() from public, anon, authenticated, checkout_executor;

drop trigger if exists payment_attempts_create_bkash_state on public.payment_attempts;
create trigger payment_attempts_create_bkash_state
  after insert on public.payment_attempts
  for each row execute function checkout_private.create_bkash_payment_state();

-- A pending database attempt may be expired automatically only before an
-- external payment session has started. Once a payment ID exists, the server
-- must query bKash before releasing stock.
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
    join checkout_private.bkash_payment_state as state
      on state.attempt_id = attempt.id
    where attempt.status = 'pending'
      and attempt.bkash_payment_id is null
      and state.create_state = 'ready'
      and attempt.expires_at <= pg_catalog.clock_timestamp()
    order by attempt.expires_at, attempt.id
    limit p_batch_size
    for update of attempt, state skip locked
  loop
    if checkout_private.release_bkash_checkout_reservation(v_attempt_id, 'expired') then
      v_expired_count := v_expired_count + 1;
    end if;
  end loop;

  return v_expired_count;
end
$function$;

comment on function checkout_private.expire_pending_bkash_attempts(integer) is
  'Expires only attempts for which no bKash payment creation was started. Payment IDs and uncertain creates require server reconciliation.';

create or replace function checkout_private.start_bkash_payment_creation(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_attempt public.payment_attempts%rowtype;
  v_order public.orders%rowtype;
  v_state checkout_private.bkash_payment_state%rowtype;
  v_start_required boolean := false;
begin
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

  if not found then
    raise exception 'Payment state is missing for the checkout attempt'
      using errcode = '23514';
  end if;

  select *
    into v_order
  from public.orders as order_row
  where order_row.id = v_attempt.order_id
  for update;

  if v_attempt.status = 'pending'
     and v_attempt.bkash_payment_id is null
     and v_state.create_state = 'ready'
     and v_attempt.expires_at <= pg_catalog.clock_timestamp() then
    perform checkout_private.release_bkash_checkout_reservation(p_attempt_id, 'expired');
    select *
      into v_attempt
    from public.payment_attempts as attempt
    where attempt.id = p_attempt_id;
  end if;

  if v_attempt.status = 'pending'
     and (v_order.payment_method <> 'bkash'
       or v_order.payment_status <> 'pending'
       or v_order.total <> v_attempt.expected_amount
       or v_attempt.currency <> 'BDT') then
    raise exception 'Checkout order is inconsistent'
      using errcode = '23514';
  end if;

  if v_attempt.status = 'pending'
     and v_state.create_state = 'ready'
     and v_attempt.bkash_payment_id is null
     and v_attempt.expires_at > pg_catalog.clock_timestamp() then
    update checkout_private.bkash_payment_state
    set create_state = 'creating',
        updated_at = pg_catalog.clock_timestamp()
    where attempt_id = p_attempt_id;
    v_state.create_state := 'creating';
    v_start_required := true;
  end if;

  return pg_catalog.jsonb_build_object(
    'payment_attempt_id', v_attempt.id,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'expected_amount', v_attempt.expected_amount::text,
    'currency', v_attempt.currency,
    'status', v_attempt.status,
    'expires_at', v_attempt.expires_at,
    'create_state', v_state.create_state,
    'execute_state', v_state.execute_state,
    'payment_id', v_attempt.bkash_payment_id,
    'checkout_url', v_state.checkout_url,
    'provider_expires_at', v_state.provider_expires_at,
    'callback_signatures', v_state.callback_signatures,
    'start_required', v_start_required
  );
end
$function$;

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
     or p_checkout_url !~ '^https://sandbox\.payment\.bkash\.com/'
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

create or replace function checkout_private.mark_bkash_payment_create_uncertain(p_attempt_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update checkout_private.bkash_payment_state as state
  set create_state = 'uncertain',
      updated_at = pg_catalog.clock_timestamp()
  from public.payment_attempts as attempt
  where state.attempt_id = p_attempt_id
    and attempt.id = state.attempt_id
    and attempt.status = 'pending'
    and attempt.bkash_payment_id is null
    and state.create_state = 'creating';

  return found;
end
$function$;

create or replace function checkout_private.fail_bkash_payment_creation(p_attempt_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_attempt_status text;
  v_create_state text;
begin
  select attempt.status, state.create_state
    into v_attempt_status, v_create_state
  from public.payment_attempts as attempt
  join checkout_private.bkash_payment_state as state
    on state.attempt_id = attempt.id
  where attempt.id = p_attempt_id
  for update of attempt, state;

  if not found
     or v_attempt_status <> 'pending'
     or v_create_state <> 'creating' then
    return false;
  end if;

  update checkout_private.bkash_payment_state
  set create_state = 'failed',
      execute_state = 'closed',
      updated_at = pg_catalog.clock_timestamp()
  where attempt_id = p_attempt_id;

  return checkout_private.release_bkash_checkout_reservation(p_attempt_id, 'failed');
end
$function$;

create or replace function checkout_private.lookup_bkash_payment(p_payment_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if p_payment_id is null or pg_catalog.char_length(p_payment_id) not between 1 and 200 then
    return null;
  end if;

  select pg_catalog.jsonb_build_object(
    'payment_attempt_id', attempt.id,
    'order_id', order_row.id,
    'order_number', order_row.order_number,
    'expected_amount', attempt.expected_amount::text,
    'currency', attempt.currency,
    'attempt_status', attempt.status,
    'payment_id', attempt.bkash_payment_id,
    'transaction_id', attempt.bkash_transaction_id,
    'create_state', state.create_state,
    'execute_state', state.execute_state,
    'provider_expires_at', state.provider_expires_at,
    'callback_signatures', state.callback_signatures
  )
    into v_result
  from public.payment_attempts as attempt
  join public.orders as order_row on order_row.id = attempt.order_id
  join checkout_private.bkash_payment_state as state on state.attempt_id = attempt.id
  where attempt.bkash_payment_id = p_payment_id;

  return v_result;
end
$function$;

create or replace function checkout_private.claim_bkash_payment_execution(
  p_attempt_id uuid,
  p_payment_id text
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
  select *
    into v_attempt
  from public.payment_attempts as attempt
  where attempt.id = p_attempt_id
  for update;

  if not found or v_attempt.bkash_payment_id is distinct from p_payment_id then
    return pg_catalog.jsonb_build_object('claimed', false, 'reason', 'not_found');
  end if;

  select *
    into v_state
  from checkout_private.bkash_payment_state as state
  where state.attempt_id = p_attempt_id
  for update;

  if v_attempt.status <> 'pending'
     or v_state.create_state <> 'created'
     or v_state.execute_state <> 'ready'
     or v_state.provider_expires_at <= pg_catalog.clock_timestamp() then
    return pg_catalog.jsonb_build_object(
      'claimed', false,
      'attempt_status', v_attempt.status,
      'execute_state', v_state.execute_state
    );
  end if;

  update checkout_private.bkash_payment_state
  set execute_state = 'executing',
      updated_at = pg_catalog.clock_timestamp()
  where attempt_id = p_attempt_id;

  return pg_catalog.jsonb_build_object('claimed', true);
end
$function$;

create or replace function checkout_private.mark_bkash_payment_execution_uncertain(
  p_attempt_id uuid,
  p_payment_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update checkout_private.bkash_payment_state as state
  set execute_state = 'uncertain',
      updated_at = pg_catalog.clock_timestamp()
  from public.payment_attempts as attempt
  where state.attempt_id = p_attempt_id
    and attempt.id = state.attempt_id
    and attempt.bkash_payment_id = p_payment_id
    and attempt.status = 'pending'
    and state.execute_state = 'executing';

  return found;
end
$function$;

create or replace function checkout_private.settle_bkash_payment(
  p_attempt_id uuid,
  p_payment_id text,
  p_transaction_id text,
  p_amount text,
  p_currency text,
  p_invoice text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_attempt public.payment_attempts%rowtype;
  v_order public.orders%rowtype;
  v_state checkout_private.bkash_payment_state%rowtype;
begin
  if p_attempt_id is null
     or p_payment_id is null
     or pg_catalog.char_length(p_payment_id) not between 1 and 200
     or p_transaction_id is null
     or pg_catalog.char_length(p_transaction_id) not between 1 and 200
     or p_amount is null
     or p_amount !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
     or p_currency is distinct from 'BDT'
     or p_invoice is null
     or pg_catalog.char_length(p_invoice) not between 1 and 255 then
    raise exception 'Verified bKash settlement data is invalid'
      using errcode = '22023';
  end if;

  select *
    into v_attempt
  from public.payment_attempts as attempt
  where attempt.id = p_attempt_id
  for update;

  if not found or v_attempt.bkash_payment_id is distinct from p_payment_id then
    raise exception 'Payment does not match the checkout attempt'
      using errcode = '23514';
  end if;

  select *
    into v_state
  from checkout_private.bkash_payment_state as state
  where state.attempt_id = p_attempt_id
  for update;

  select *
    into v_order
  from public.orders as order_row
  where order_row.id = v_attempt.order_id
  for update;

  if p_amount::numeric <> v_attempt.expected_amount
     or p_invoice is distinct from v_order.order_number
     or v_order.total <> v_attempt.expected_amount
     or v_order.payment_method <> 'bkash' then
    raise exception 'bKash settlement does not match the stored order'
      using errcode = '23514';
  end if;

  if v_attempt.status = 'succeeded' then
    if v_attempt.bkash_transaction_id = p_transaction_id
       and v_order.payment_status = 'paid' then
      return true;
    end if;
    raise exception 'Payment attempt was settled with different transaction data'
      using errcode = '23514';
  end if;

  if v_attempt.status <> 'pending'
     or v_state.create_state <> 'created'
     or v_order.payment_status <> 'pending' then
    raise exception 'Payment attempt is not eligible for settlement'
      using errcode = '23514';
  end if;

  update public.payment_attempts
  set status = 'succeeded',
      bkash_transaction_id = p_transaction_id
  where id = p_attempt_id
    and status = 'pending';

  if not found then
    raise exception 'Payment attempt changed during settlement'
      using errcode = '40001';
  end if;

  update public.orders
  set payment_status = 'paid'
  where id = v_order.id
    and payment_method = 'bkash'
    and payment_status = 'pending';

  if not found then
    raise exception 'Order changed during settlement'
      using errcode = '40001';
  end if;

  update checkout_private.bkash_payment_state
  set execute_state = 'completed',
      reconcile_lease_until = null,
      updated_at = pg_catalog.clock_timestamp()
  where attempt_id = p_attempt_id;

  return true;
end
$function$;

create or replace function checkout_private.release_verified_bkash_attempt(
  p_attempt_id uuid,
  p_payment_id text,
  p_terminal_status text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_attempt public.payment_attempts%rowtype;
  v_state checkout_private.bkash_payment_state%rowtype;
begin
  if p_terminal_status is null
     or p_terminal_status not in ('failed', 'cancelled', 'expired') then
    raise exception 'Only failed, cancelled, or expired attempts can be released'
      using errcode = '22023';
  end if;

  select *
    into v_attempt
  from public.payment_attempts as attempt
  where attempt.id = p_attempt_id
  for update;

  if not found or v_attempt.status <> 'pending'
     or v_attempt.bkash_payment_id is distinct from p_payment_id then
    return false;
  end if;

  select *
    into v_state
  from checkout_private.bkash_payment_state as state
  where state.attempt_id = p_attempt_id
  for update;

  if v_state.create_state <> 'created' then
    return false;
  end if;

  if v_state.provider_expires_at is null
     or (
       p_terminal_status = 'expired'
       and v_state.provider_expires_at > pg_catalog.clock_timestamp() - interval '5 minutes'
     ) then
    return false;
  end if;

  if checkout_private.release_bkash_checkout_reservation(p_attempt_id, p_terminal_status) then
    update checkout_private.bkash_payment_state
    set execute_state = 'closed',
        reconcile_lease_until = null,
        updated_at = pg_catalog.clock_timestamp()
    where attempt_id = p_attempt_id;
    return true;
  end if;

  return false;
end
$function$;

create or replace function checkout_private.claim_bkash_attempts_for_reconciliation(p_batch_size integer default 25)
returns table (
  payment_attempt_id uuid,
  order_id uuid,
  payment_id text,
  expected_amount text,
  currency text,
  order_number text,
  provider_expires_at timestamptz,
  execute_state text
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_batch_size is null or p_batch_size < 1 or p_batch_size > 100 then
    raise exception 'Batch size must be between 1 and 100'
      using errcode = '22023';
  end if;

  return query
  with candidates as materialized (
    select state.attempt_id,
           order_row.id,
           attempt.bkash_payment_id,
           attempt.expected_amount::text as amount,
           attempt.currency,
           order_row.order_number,
           state.provider_expires_at,
           state.execute_state
    from checkout_private.bkash_payment_state as state
    join public.payment_attempts as attempt on attempt.id = state.attempt_id
    join public.orders as order_row on order_row.id = attempt.order_id
    where attempt.status = 'pending'
      and attempt.bkash_payment_id is not null
      and state.create_state = 'created'
      and state.provider_expires_at <= pg_catalog.clock_timestamp() - interval '5 minutes'
      and (
        state.reconcile_lease_until is null
        or state.reconcile_lease_until <= pg_catalog.clock_timestamp()
      )
    order by state.provider_expires_at, state.attempt_id
    limit p_batch_size
    for update of state skip locked
  ),
  claimed as (
    update checkout_private.bkash_payment_state as state
    set reconcile_lease_until = pg_catalog.clock_timestamp() + interval '10 minutes',
        last_reconciled_at = pg_catalog.clock_timestamp(),
        updated_at = pg_catalog.clock_timestamp()
    from candidates
    where state.attempt_id = candidates.attempt_id
    returning state.attempt_id
  )
  select candidates.attempt_id,
         candidates.id,
         candidates.bkash_payment_id,
         candidates.amount,
         candidates.currency,
         candidates.order_number,
         candidates.provider_expires_at,
         candidates.execute_state
  from candidates
  join claimed on claimed.attempt_id = candidates.attempt_id;
end
$function$;

create or replace function checkout_private.defer_bkash_reconciliation(
  p_attempt_id uuid,
  p_payment_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update checkout_private.bkash_payment_state as state
  set reconcile_lease_until = pg_catalog.clock_timestamp() + interval '10 minutes',
      updated_at = pg_catalog.clock_timestamp()
  from public.payment_attempts as attempt
  where state.attempt_id = p_attempt_id
    and attempt.id = state.attempt_id
    and attempt.bkash_payment_id = p_payment_id
    and attempt.status = 'pending'
    and state.create_state = 'created';

  return found;
end
$function$;

create table checkout_private.checkout_rate_windows (
  bucket_hash text primary key check (bucket_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  request_count bigint not null check (request_count > 0),
  updated_at timestamptz not null default now()
);

create index checkout_rate_windows_expiry_idx
  on checkout_private.checkout_rate_windows (window_started_at);

revoke all on checkout_private.checkout_rate_windows from public, anon, authenticated, checkout_executor;

create or replace function checkout_private.consume_checkout_rate_limit(
  p_bucket_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_window_start timestamptz;
  v_count bigint;
begin
  if p_bucket_hash is null
     or p_bucket_hash !~ '^[0-9a-f]{64}$'
     or p_limit is null or p_limit < 1 or p_limit > 100
     or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 3600 then
    raise exception 'Invalid checkout rate-limit parameters'
      using errcode = '22023';
  end if;

  v_window_start := pg_catalog.to_timestamp(
    pg_catalog.floor(pg_catalog.date_part('epoch', v_now) / p_window_seconds) * p_window_seconds
  );

  insert into checkout_private.checkout_rate_windows as rate_window (
    bucket_hash, window_started_at, request_count, updated_at
  )
  values (p_bucket_hash, v_window_start, 1, v_now)
  on conflict (bucket_hash) do update
  set window_started_at = case
        when rate_window.window_started_at < v_window_start then v_window_start
        else rate_window.window_started_at
      end,
      request_count = case
        when rate_window.window_started_at < v_window_start then 1
        else rate_window.request_count + 1
      end,
      updated_at = v_now
  returning request_count into v_count;

  with stale as (
    select bucket_hash
    from checkout_private.checkout_rate_windows
    where window_started_at < v_now - interval '1 day'
    order by window_started_at
    limit 100
  )
  delete from checkout_private.checkout_rate_windows as rate_window
  where rate_window.bucket_hash in (select stale.bucket_hash from stale);

  return v_count <= p_limit;
end
$function$;

comment on function checkout_private.consume_checkout_rate_limit(text, integer, integer) is
  'Atomic fixed-window limiter keyed by an application-HMAC, not a stored client IP.';

revoke all on function checkout_private.release_bkash_checkout_reservation(uuid, text) from checkout_executor;

revoke all on function checkout_private.start_bkash_payment_creation(uuid) from public, anon, authenticated;
revoke all on function checkout_private.record_bkash_payment_created(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function checkout_private.mark_bkash_payment_create_uncertain(uuid) from public, anon, authenticated;
revoke all on function checkout_private.fail_bkash_payment_creation(uuid) from public, anon, authenticated;
revoke all on function checkout_private.lookup_bkash_payment(text) from public, anon, authenticated;
revoke all on function checkout_private.claim_bkash_payment_execution(uuid, text) from public, anon, authenticated;
revoke all on function checkout_private.mark_bkash_payment_execution_uncertain(uuid, text) from public, anon, authenticated;
revoke all on function checkout_private.settle_bkash_payment(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke all on function checkout_private.release_verified_bkash_attempt(uuid, text, text) from public, anon, authenticated;
revoke all on function checkout_private.claim_bkash_attempts_for_reconciliation(integer) from public, anon, authenticated;
revoke all on function checkout_private.defer_bkash_reconciliation(uuid, text) from public, anon, authenticated;
revoke all on function checkout_private.consume_checkout_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke all on function checkout_private.expire_pending_bkash_attempts(integer) from public, anon, authenticated;

grant execute on function checkout_private.start_bkash_payment_creation(uuid) to checkout_executor;
grant execute on function checkout_private.record_bkash_payment_created(uuid, text, text, jsonb) to checkout_executor;
grant execute on function checkout_private.mark_bkash_payment_create_uncertain(uuid) to checkout_executor;
grant execute on function checkout_private.fail_bkash_payment_creation(uuid) to checkout_executor;
grant execute on function checkout_private.lookup_bkash_payment(text) to checkout_executor;
grant execute on function checkout_private.claim_bkash_payment_execution(uuid, text) to checkout_executor;
grant execute on function checkout_private.mark_bkash_payment_execution_uncertain(uuid, text) to checkout_executor;
grant execute on function checkout_private.settle_bkash_payment(uuid, text, text, text, text, text) to checkout_executor;
grant execute on function checkout_private.release_verified_bkash_attempt(uuid, text, text) to checkout_executor;
grant execute on function checkout_private.claim_bkash_attempts_for_reconciliation(integer) to checkout_executor;
grant execute on function checkout_private.defer_bkash_reconciliation(uuid, text) to checkout_executor;
grant execute on function checkout_private.consume_checkout_rate_limit(text, integer, integer) to checkout_executor;
grant execute on function checkout_private.expire_pending_bkash_attempts(integer) to checkout_executor;

notify pgrst, 'reload schema';
