-- Public reads are needed for storefront product images; only verified owners can mutate objects.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view product images" on storage.objects;
create policy "Public can view product images"
  on storage.objects for select to public
  using (bucket_id = 'product-images');

drop policy if exists "Owners upload product images" on storage.objects;
create policy "Owners upload product images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (select public.is_owner())
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
  );

drop policy if exists "Owners update product images" on storage.objects;
create policy "Owners update product images"
  on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and (select public.is_owner()))
  with check (
    bucket_id = 'product-images'
    and (select public.is_owner())
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
  );

drop policy if exists "Owners delete product images" on storage.objects;
create policy "Owners delete product images"
  on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (select public.is_owner()));
