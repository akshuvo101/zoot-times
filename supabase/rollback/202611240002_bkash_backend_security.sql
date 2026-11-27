-- Roll back Phase 2 only before any bKash session was started or payment was recorded.
-- Run in the Supabase SQL Editor as a database owner.
begin;

do $rollback_guard$
begin
  if exists (
    select 1
    from public.payment_attempts
    where bkash_payment_id is not null
       or status = 'succeeded'
  ) then
    raise exception 'Rollback refused: bKash payment history exists';
  end if;

  if exists (
    select 1
    from checkout_private.bkash_payment_state
    where create_state <> 'ready'
       or execute_state <> 'ready'
       or checkout_url is not null
       or callback_signatures <> '{}'::jsonb
       or provider_expires_at is not null
  ) then
    raise exception 'Rollback refused: payment-session state exists';
  end if;
end
$rollback_guard$;

drop function checkout_private.start_bkash_payment_creation(uuid);
drop function checkout_private.record_bkash_payment_created(uuid, text, text, jsonb);
drop function checkout_private.mark_bkash_payment_create_uncertain(uuid);
drop function checkout_private.fail_bkash_payment_creation(uuid);
drop function checkout_private.lookup_bkash_payment(text);
drop function checkout_private.claim_bkash_payment_execution(uuid, text);
drop function checkout_private.mark_bkash_payment_execution_uncertain(uuid, text);
drop function checkout_private.settle_bkash_payment(uuid, text, text, text, text, text);
drop function checkout_private.release_verified_bkash_attempt(uuid, text, text);
drop function checkout_private.claim_bkash_attempts_for_reconciliation(integer);
drop function checkout_private.defer_bkash_reconciliation(uuid, text);
drop function checkout_private.consume_checkout_rate_limit(text, integer, integer);
drop trigger if exists payment_attempts_create_bkash_state on public.payment_attempts;
drop function checkout_private.create_bkash_payment_state();
drop table checkout_private.checkout_rate_windows;
drop table checkout_private.bkash_payment_state;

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

grant execute on function checkout_private.release_bkash_checkout_reservation(uuid, text) to checkout_executor;
grant execute on function checkout_private.expire_pending_bkash_attempts(integer) to checkout_executor;

notify pgrst, 'reload schema';
commit;
