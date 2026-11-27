-- Run after the admin business tables migration.
do $migration$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'products'
      and column_name = 'is_featured'
  ) then
    alter table public.products
      add column is_featured boolean not null default false;

    update public.products
    set is_featured = true
    where tag = 'Featured';
  end if;
end
$migration$;

notify pgrst, 'reload schema';
