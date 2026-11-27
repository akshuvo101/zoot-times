-- Run after migrations 001-004 in Supabase SQL Editor.
-- Sample storefront listings are imported as inactive drafts for owner review.
with legacy_products as materialized (
  select *
  from (values
    (
      'classic-timepiece',
      'Classic Timepiece',
      'watches',
      'A versatile everyday timepiece with a clean, timeless profile.',
      'A considered finishing touch for everyday looks and special occasions. This sample listing is for demonstration; please confirm product specifications, materials, availability and final price with Zoot Times before ordering.',
      2490,
      2990,
      'Best Seller',
      'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1000&q=85',
      array[
        'https://images.unsplash.com/photo-1524805444758-089113d48a6d?auto=format&fit=crop&w=1200&q=85',
        'https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=1200&q=85'
      ]::text[],
      12,
      false
    ),
    (
      'signature-essence',
      'Signature Essence',
      'perfumes',
      'A fragrance selection for everyday moments and thoughtful gifting.',
      'A versatile fragrance concept to accompany your daily routine or a thoughtful gift. This sample listing is for demonstration; please confirm volume, fragrance notes, origin, availability and final price with Zoot Times before ordering.',
      1850,
      null,
      'Featured',
      'https://images.unsplash.com/photo-1594035910387-fea47794261f?auto=format&fit=crop&w=1000&q=85',
      array[
        'https://images.unsplash.com/photo-1541643600914-78b084683601?auto=format&fit=crop&w=1200&q=85',
        'https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?auto=format&fit=crop&w=1200&q=85'
      ]::text[],
      8,
      true
    ),
    (
      'golden-elegance',
      'Golden Elegance',
      'jewelry',
      'A modern accessory selected to complement your personal style.',
      'A refined accessory concept that adds a considered detail to everyday style. This sample listing is for demonstration; please confirm materials, care instructions, availability and final price with Zoot Times before ordering.',
      1290,
      null,
      'New',
      'https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=1000&q=85',
      array[
        'https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=1200&q=85',
        'https://images.unsplash.com/photo-1630019852942-f89202989a59?auto=format&fit=crop&w=1200&q=85'
      ]::text[],
      15,
      false
    ),
    (
      'minimalist-watch',
      'Minimalist Watch',
      'watches',
      'A minimalist watch concept for a refined everyday look.',
      'A pared-back timepiece concept designed to sit comfortably alongside a range of personal styles. This sample listing is for demonstration; please confirm product specifications, materials, availability and final price with Zoot Times before ordering.',
      2150,
      null,
      'Featured',
      'https://images.unsplash.com/photo-1524805444758-089113d48a6d?auto=format&fit=crop&w=1000&q=85',
      array[
        'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1200&q=85',
        'https://images.unsplash.com/photo-1533139502658-0198f920d8e8?auto=format&fit=crop&w=1200&q=85'
      ]::text[],
      5,
      true
    ),
    (
      'amber-noir',
      'Amber Noir',
      'perfumes',
      'A warm, expressive fragrance concept for day-to-evening wear.',
      'An atmospheric fragrance concept imagined for a personal collection and considered gifting. This sample listing is for demonstration; please confirm volume, fragrance notes, origin, availability and final price with Zoot Times before ordering.',
      2190,
      null,
      'Best Seller',
      'https://images.unsplash.com/photo-1541643600914-78b084683601?auto=format&fit=crop&w=1000&q=85',
      array[
        'https://images.unsplash.com/photo-1594035910387-fea47794261f?auto=format&fit=crop&w=1200&q=85',
        'https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?auto=format&fit=crop&w=1200&q=85'
      ]::text[],
      7,
      false
    ),
    (
      'sculpted-hoops',
      'Sculpted Hoops',
      'jewelry',
      'A sculptural jewelry silhouette with a quietly polished feel.',
      'A modern jewelry concept with a distinctive shape that works for everyday styling or a more dressed-up look. This sample listing is for demonstration; please confirm materials, care instructions, availability and final price with Zoot Times before ordering.',
      1590,
      null,
      'Featured',
      'https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=1000&q=85',
      array[
        'https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=1200&q=85',
        'https://images.unsplash.com/photo-1630019852942-f89202989a59?auto=format&fit=crop&w=1200&q=85'
      ]::text[],
      10,
      true
    ),
    (
      'midnight-chronograph',
      'Midnight Chronograph',
      'watches',
      'A confident dark-dial watch concept with a versatile profile.',
      'A bold, dark-dial timepiece concept for those who prefer a more defined accessory. This sample listing is for demonstration; please confirm product specifications, materials, availability and final price with Zoot Times before ordering.',
      3290,
      null,
      'New',
      'https://images.unsplash.com/photo-1533139502658-0198f920d8e8?auto=format&fit=crop&w=1000&q=85',
      array[
        'https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=1200&q=85',
        'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1200&q=85'
      ]::text[],
      6,
      false
    ),
    (
      'botanical-mist',
      'Botanical Mist',
      'perfumes',
      'A light fragrance concept inspired by fresh, botanical notes.',
      'A fresh fragrance concept for those drawn to a lighter, botanical character. This sample listing is for demonstration; please confirm volume, fragrance notes, origin, availability and final price with Zoot Times before ordering.',
      1690,
      null,
      'New',
      'https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?auto=format&fit=crop&w=1000&q=85',
      array[
        'https://images.unsplash.com/photo-1594035910387-fea47794261f?auto=format&fit=crop&w=1200&q=85',
        'https://images.unsplash.com/photo-1541643600914-78b084683601?auto=format&fit=crop&w=1200&q=85'
      ]::text[],
      11,
      false
    ),
    (
      'modern-pendant',
      'Modern Pendant',
      'jewelry',
      'A clean pendant design concept for effortless layering.',
      'A simple pendant concept designed to complement layered looks or stand on its own. This sample listing is for demonstration; please confirm materials, chain length, care instructions, availability and final price with Zoot Times before ordering.',
      1890,
      null,
      'Best Seller',
      'https://images.unsplash.com/photo-1630019852942-f89202989a59?auto=format&fit=crop&w=1000&q=85',
      array[
        'https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=1200&q=85',
        'https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=1200&q=85'
      ]::text[],
      9,
      false
    )
  ) as products(
    slug, name, category, description, full_description, price,
    compare_at_price, tag, image, gallery_images, stock, is_featured
  )
),
existing_matches as materialized (
  select legacy_products.*, matches.id as existing_id, matches.slug as existing_slug,
    matches.name as existing_name, matches.image as existing_image,
    matches.match_reason
  from legacy_products
  left join lateral (
    select products.id, products.slug, products.name, products.image,
      case
        when lower(btrim(products.slug)) = lower(btrim(legacy_products.slug)) then 'slug'
        when lower(btrim(products.name)) = lower(btrim(legacy_products.name)) then 'name'
        else 'image'
      end as match_reason
    from public.products
    where lower(btrim(products.slug)) = lower(btrim(legacy_products.slug))
      or lower(btrim(products.name)) = lower(btrim(legacy_products.name))
      or (products.image <> '' and products.image = legacy_products.image)
    order by
      case
        when lower(btrim(products.slug)) = lower(btrim(legacy_products.slug)) then 1
        when lower(btrim(products.name)) = lower(btrim(legacy_products.name)) then 2
        else 3
      end,
      products.id
    limit 1
  ) as matches on true
),
gallery_backfilled as (
  update public.products as product
  set gallery_images = sample.gallery_images
  from existing_matches as sample
  where product.id = sample.existing_id
    and sample.match_reason = 'slug'
    and sample.existing_slug = sample.slug
    and sample.existing_name = sample.name
    and sample.existing_image = sample.image
    and cardinality(product.gallery_images) = 0
  returning product.slug
),
inserted as (
  insert into public.products (
    name, slug, category, description, full_description, price,
    compare_at_price, tag, stock, image, gallery_images, active, is_featured
  )
  select
    name, slug, category, description, full_description, price,
    compare_at_price, tag, stock, image, gallery_images, false, is_featured
  from existing_matches
  where existing_id is null
  on conflict (slug) do nothing
  returning slug
)
select
  count(*) as products_discovered_in_frontend,
  count(*) filter (where existing_id is not null) as already_present_or_matched,
  (select count(*) from inserted) as newly_migrated_as_inactive_drafts,
  count(*) - (select count(*) from inserted) as skipped_to_avoid_duplicates,
  (select count(*) from gallery_backfilled) as existing_galleries_filled_when_empty,
  count(*) filter (
    where existing_id is not null and (
      match_reason <> 'slug'
      or existing_slug <> slug
      or existing_name <> name
      or existing_image <> image
    )
  ) as possible_matches_requiring_manual_review,
  coalesce(
    jsonb_agg(jsonb_build_object(
      'frontend_slug', slug,
      'matched_database_slug', existing_slug,
      'matched_database_name', existing_name,
      'match_reason', match_reason
    )) filter (where existing_id is not null),
    '[]'::jsonb
  ) as skipped_match_details,
  jsonb_agg(slug order by slug) filter (where existing_id is null) as imported_draft_slugs
from existing_matches;
