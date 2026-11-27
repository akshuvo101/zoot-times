-- Roll back only before any payment attempts have been committed.
-- Run in the Supabase SQL Editor as a database owner.
begin;

do $rollback_guard$
declare
  v_executor_oid oid;
begin
  if exists (select 1 from public.payment_attempts) then
    raise exception 'Rollback refused: payment attempts exist; preserve payment history';
  end if;

  select oid into v_executor_oid
  from pg_catalog.pg_roles
  where rolname = 'checkout_executor';

  if v_executor_oid is not null and exists (
    select 1
    from pg_catalog.pg_auth_members
    where roleid = v_executor_oid
       or member = v_executor_oid
  ) then
    raise exception 'Rollback refused: revoke checkout_executor membership from login roles first';
  end if;
end
$rollback_guard$;

drop function checkout_private.create_bkash_checkout_order(jsonb, text, text, text, jsonb, uuid);
drop function checkout_private.expire_pending_bkash_attempts(integer);
drop function checkout_private.release_bkash_checkout_reservation(uuid, text);
drop policy if exists "Owners read payment attempts" on public.payment_attempts;
drop trigger if exists payment_attempts_guard_state on public.payment_attempts;
drop trigger if exists payment_attempts_set_updated_at on public.payment_attempts;
drop table public.payment_attempts;
drop function checkout_private.guard_bkash_payment_attempt_update();
drop sequence public.checkout_order_number_seq;

revoke update (status) on public.orders from authenticated;
grant insert, update, delete on public.orders to authenticated;
grant insert, update, delete on public.order_items to authenticated;

revoke usage on schema checkout_private from checkout_executor;
drop schema checkout_private;
drop role checkout_executor;

notify pgrst, 'reload schema';
commit;
