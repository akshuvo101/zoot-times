# Zoot Times

Zoot Times is a Next.js 16 App Router storefront with a Supabase-backed owner console. Guest checkout collects customer and delivery details and supports Cash on Delivery (COD) order placement. bKash remains disabled in checkout and is labeled “Coming Soon”; COD does not require bKash credentials.

## Supabase setup

1. Create a Supabase project and open **SQL Editor**.
2. Run the migrations in order:
   - [`202611230001_admin_business_tables.sql`](./supabase/migrations/202611230001_admin_business_tables.sql)
   - [`202611230002_product_image_storage.sql`](./supabase/migrations/202611230002_product_image_storage.sql)
   - [`202611230003_product_homepage_featured.sql`](./supabase/migrations/202611230003_product_homepage_featured.sql)
   - [`202611230004_product_gallery_images.sql`](./supabase/migrations/202611230004_product_gallery_images.sql)
   - [`202611240001_bkash_payment_foundation.sql`](./supabase/migrations/202611240001_bkash_payment_foundation.sql)
   - [`202611240002_bkash_backend_security.sql`](./supabase/migrations/202611240002_bkash_backend_security.sql)
   - [`202611250001_phase1_checkout_runtime_fixes.sql`](./supabase/migrations/202611250001_phase1_checkout_runtime_fixes.sql)
   - [`202611260001_cod_checkout_orders.sql`](./supabase/migrations/202611260001_cod_checkout_orders.sql)
3. Copy `.env.example` to `.env.local` and set:
   - `NEXT_PUBLIC_SUPABASE_URL`: project URL.
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: publishable/anon key.
   - `NEXT_PUBLIC_SITE_URL`: app origin, without a trailing slash; use `http://localhost:3000` locally and the HTTPS origin in production.
4. In Supabase **Authentication → URL Configuration**, set the Site URL and add `<NEXT_PUBLIC_SITE_URL>/admin/reset-password` to the redirect URL allowlist.
5. In **Authentication → Providers → Email**, enable email/password sign-in. Disable public sign-ups; the application does not provide customer or administrator registration.
6. Create the initial owner in **Authentication → Users** using the authorized Gmail address and a strong password. Confirm the email if required.
7. Copy the new Auth user's UUID and run this controlled bootstrap in the SQL Editor:

   ```sql
   update public.profiles
   set role = 'owner'
   where id = 'AUTH_USER_UUID';

   select id, email, role
   from public.profiles
   where id = 'AUTH_USER_UUID' and role = 'owner';
   ```

   Confirm the `select` returns exactly one row. The profile trigger creates new profiles with the `customer` role. Only a trusted SQL Editor operator can assign the `owner` role; neither email address nor client-editable user metadata grants it. To revoke access, change the role back to `customer`.

The app uses the anon key together with the owner's authenticated JWT and RLS. **Do not add a service-role key to this app's environment.** It is not required by the implementation. Use HTTPS in production and enable MFA for the owner account. The checkout server additionally needs a dedicated restricted PostgreSQL login as described below; do not use a Supabase service-role key for checkout.

### Product image storage

The second migration creates the public `product-images` Supabase Storage bucket with a 5 MB file-size limit and JPG, PNG, and WebP allowlist. It adds public read access for storefront images and restricts object insert, update, and delete to authenticated owner profiles. The upload is handled by a server action using the existing HTTP-only owner session; the browser never receives an access token or service-role key. The resulting public URL is saved in `products.image`.

The product form also checks MIME type and image file signatures before upload. On phones, the native file chooser can offer the photo library or camera when supported by the browser and operating system.

Start locally:

```bash
npm ci
npm run dev
```

Open `/admin/login`. The owner console validates Gmail/password through Supabase Auth and checks the account's live `profiles.role` on the server. Admin operations use protected server actions and owner-only RLS. Sessions are held in an HTTP-only cookie and revoked at Supabase on sign-out.

## Included database and admin features

- `profiles`: non-client-writable database roles used for owner authorization.
- `categories` and `products`: owner CRUD, with active catalogue reads for the storefront.
- `products.is_featured`: owner-controlled homepage Featured shelf visibility; existing products tagged `Featured` are preserved as featured by the migration. Best Seller and New shelves continue to use their existing product tags.
- `orders` and `order_items`: owner-only order records and relational line items.
- Owner dashboard statistics, recent order/customer details, order status updates, category and product management, and password recovery.
- Responsive admin navigation, searchable/filterable paginated product and order lists, and mobile product image upload.
- No standalone `customers` or `site_settings` table: guest checkout does not create customer accounts; customer contact details are stored with each order, and the storefront has no settings workflow.

The first migration seeds the storefront's existing three categories, but does not insert fictitious products or orders. Add verified products through the owner console. The homepage, shop, and admin all use the same Supabase product records; the static sample catalogue is only a preview fallback when Supabase is not set up.

### Importing the existing sample catalogue

The current frontend catalogue contains nine explicitly marked sample listings. To make them manageable in Admin → Products without publishing demo prices/details as real inventory, run [`202611230001_static_homepage_products.sql`](./supabase/seeds/202611230001_static_homepage_products.sql) in the Supabase SQL Editor after migrations 001–004. The script preserves the existing names, descriptions, categories, tags, prices, stock values, primary image URLs, and additional gallery images; it skips matches by slug, normalized name, or image and never overwrites existing product details. For an exact slug/name/image match, it fills gallery images only when the database gallery is empty. New rows are imported inactive so the owner can verify the sample information before publishing. The final result row reports discovered items, matches, inserted drafts, empty galleries filled, skipped duplicates, and possible name/image conflicts requiring review. The SQL Editor must run the complete script to produce the reconciliation counts.

### bKash payment database foundation (Phase 1)

The fifth migration adds `payment_attempts` and database-only checkout operations. It does not change existing `orders.payment_method` defaults or rewrite historical COD or payment-status values. The storefront currently accepts COD only; COD orders use `payment_method = 'cod'`, `payment_status = 'unpaid'`, `status = 'pending'`, and the existing zero delivery fee.

- `payment_attempts` is linked to `orders` with `ON DELETE RESTRICT`; provider and currency are constrained to bKash and BDT. Payment IDs and transaction IDs are unique when present. Idempotency keys are unique, and one pending attempt is allowed per order.
- `checkout_private.create_bkash_checkout_order(...)` accepts product IDs and quantities plus customer and delivery details. It reads current product prices and stock, validates active products/categories, locks rows in a stable order, decrements `products.stock`, creates the order and item snapshots, and creates a 15-minute pending attempt in one database transaction. Repeating the same key and payload returns the same order; reusing a key with different data is rejected.
- `checkout_private.release_bkash_checkout_reservation(...)` permits only `failed`, `cancelled`, or `expired` terminal states. It restores reserved stock once and never marks an order paid. `checkout_private.expire_pending_bkash_attempts(...)` releases overdue reservations in bounded batches. A trigger prevents changing an attempt's order, expected amount, idempotency key, or terminal state. There is deliberately no function or direct API permission to mark a payment as paid in this phase.
- During a pending checkout, `products.stock` represents available-to-sell stock and is reduced immediately. Successful payment keeps it reduced; failed, cancelled, or expired attempts restore it. Any future manual stock adjustment must use that available-to-sell meaning.
- The new table has RLS enabled, no public writes, and owner-only reads. Existing owner order management retains permission to update `orders.status` only; payment fields are not directly updateable through the app API. Order and line-item mutations are restricted to the database functions, preventing API edits/deletes from changing the charged-order snapshot.
- The migration creates a non-API `checkout_private` schema and a `checkout_executor` **NOLOGIN** role with execute permission only on the narrowly scoped database functions. It is not a Supabase service-role key and has no direct table or sequence privileges. The functions are not executable by `anon` or `authenticated`. Before a future checkout server can call them, configure a dedicated server-only database login as a member of `checkout_executor`; never expose its connection secret to a browser or place it in a `NEXT_PUBLIC_` variable. The migration does not create a password or modify local environment files.

This permission model intentionally means a future guest-checkout server cannot call the function through the existing anon-key REST helper: that helper has no trusted server identity, and granting the function to `anon` would let anyone invoke it directly and reserve stock. The future server must use a direct PostgreSQL connection authenticated as the restricted login role, or an equivalently isolated trusted execution channel. Do not solve this by using the Supabase service-role key.

The checkout functions are `SECURITY DEFINER` with an empty `search_path` and schema-qualified table references. They bypass table RLS only inside their fixed SQL bodies; the `checkout_executor` role itself has no direct table privileges and is not exposed through the Supabase Data API. This is a deliberate trust boundary: review any future change to these functions carefully, and do not add dynamic SQL or a public function that accepts caller-supplied payment status.

The checkout function also runs one bounded expiration batch before creating a new order. This is opportunistic cleanup, not a scheduler. For timely release when no new checkout occurs, enable `pg_cron` in the Supabase Dashboard and schedule the function explicitly. For example, after enabling the extension, run:

```sql
select cron.schedule(
  'zoot-expire-bkash-checkouts',
  '* * * * *',
  'select checkout_private.expire_pending_bkash_attempts(100);'
);
```

Verify the job in `cron.job`; do not schedule it twice. The cleanup function is safe to retry. The database migration does not assume `pg_cron` is enabled.

To exercise the transactional SQL checks, use a **disposable** database after applying the migrations:

```text
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/202611240001_bkash_payment_foundation.sql
```

The test transaction rolls back its fixture rows. The separate `supabase/tests/bkash_checkout_concurrency.sql` workload is intended for `pgbench` with two clients and a disposable active product set to stock `1`; one checkout should succeed and the competing checkout should fail for insufficient stock.

```text
pgbench -n -c 2 -t 1 -D product_id=<PRODUCT_UUID> -f supabase/tests/bkash_checkout_concurrency.sql "$CHECKOUT_DATABASE_URL"
```

Rollback is intentionally guarded: run [`202611240001_bkash_payment_foundation.sql`](./supabase/rollback/202611240001_bkash_payment_foundation.sql) only before any payment attempts exist. If a server login has been added as a member of `checkout_executor`, revoke that membership first. The rollback restores the original owner order insert/update grant and removes only the new objects; it does not alter historical orders.

## Guest checkout and COD

- Customers can place an order without creating an account. Full name, Bangladesh mobile number, and delivery address are required; email and delivery instructions are optional.
- COD orders are created with `payment_method = 'cod'`, `payment_status = 'unpaid'`, and `status = 'pending'`. The database rechecks current product prices and stock, creates an order number and item snapshots, and reserves stock atomically.
- Checkout retries use an idempotency key. Repeating the same request returns the existing order; reusing the key with different details is rejected. The stored idempotency value is a hash, not a duplicate copy of the customer's personal details.
- Admin → Orders shows payment method/status and lets the owner update fulfillment status. Cancelling an unpaid COD order restores its stock once; marking it delivered sets its payment status to paid.
- Apply the migrations in order and configure the restricted server-only `CHECKOUT_DATABASE_URL` login as a member of `checkout_executor` before accepting live orders. Do not use a service-role key or expose this connection string in a `NEXT_PUBLIC_` variable.
- The current verified delivery fee is zero, matching the existing checkout pricing and COD database function. Update both trusted server-side pricing and the database order-creation function together if the merchant later sets delivery charges.

## bKash integration (disabled in the storefront)

The existing server-side bKash client, payment records, callback handling, and reconciliation code are retained, but checkout does not start bKash payments. The storefront labels bKash “Coming Soon,” and the checkout API rejects bKash requests. Do not configure or use bKash credentials to accept COD orders.

Do not treat existing bKash endpoints or sandbox code as enabled payment functionality. bKash must remain disabled until merchant credentials and a reviewed, tested payment integration are deliberately configured. COD checkout does not use or require bKash credentials.

Automated tests mock the bKash HTTP and database boundaries; they do not prove compatibility with the actual provider.

## Existing workflow limitations

- The COD order flow is implemented in the app and database migration, but it must be deployed and tested against a disposable Supabase project before taking live orders.
- The retained bKash integration is not available in checkout and has not been tested against the actual bKash sandbox; do not treat mocked tests as a provider integration test.
- Courier integration, customer notifications, returns/refunds processing, audit logs, and backup procedures remain deployment/business tasks.
- Courier integration, customer notifications, returns/refunds processing, audit logs, and backup procedures remain deployment/business tasks.
- The existing sample catalogue remains available for preview when Supabase is unconfigured or its catalogue tables/relationship have not yet been created. The storefront marks this preview mode; it is not a replacement for the database catalogue. Other database/network errors are surfaced rather than silently replaced with sample data.

## Validation

```bash
npm run lint
npm run typecheck
npm run build
```

The project also supports the existing standalone Docker output. Set `NEXT_PUBLIC_SITE_URL` to the deployed HTTPS origin.
