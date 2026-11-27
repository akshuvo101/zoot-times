# Zoot Times security review

## Executive summary

The source review found no confirmed Critical or High vulnerabilities. One Medium API resource-abuse gap and one Low security-header hardening gap were identified and fixed. This review did not access production systems, change production data, or deploy the application.

## Findings

| # | Severity | Location | Finding and status | Confidence |
|---|---|---|---|---|
| 1 | 🟡 MEDIUM | `src/app/api/checkout/quote/route.ts:18,30-33`; `src/lib/bkash/http.ts:76-159` | The public quote endpoint previously had no request-size cap or distributed rate limit. Fixed with a streaming 16 KiB request limit and a database-backed limit of 30 requests per 10 minutes per address. | 9/10 |
| 2 | ⚪ LOW | `next.config.ts:20-23`; `src/proxy.ts:4-38` | Baseline defensive headers and a Content-Security-Policy were absent. Added baseline response headers and a per-request nonce CSP. A local production-build browser check confirmed scripts hydrate under the policy without CSP errors. | 8/10 |

No confirmed Critical or High findings remain. The findings above describe the state before remediation; both are fixed in the current worktree.

## Review coverage and remediation

- **Secrets:** `.gitignore` excludes local environment files. No credential values were found in the reachable tracked Git objects or inspected public build assets. The ignored, untracked `.env.local` contains local environment credentials; values were not printed or copied. Rotate any credentials from it only if that file was shared or exposed. No service-role key is required by the application source; do not add one to Vercel.
- **Authentication and authorization:** Admin access is checked server-side using the authenticated Supabase identity and the owner profile. An added test confirms a non-owner cannot obtain an admin session or reach an admin data request. Guest checkout remains separate from admin authentication.
- **Rendering and input handling:** No unsafe HTML rendering or executable user-content sink was confirmed in the reviewed UI. Customer/product content uses React rendering. Checkout validates input and rechecks product data on the server.
- **Checkout integrity:** COD orders use the existing order-creation flow and database conventions. Server-side pricing, product availability, COD-only enforcement, and idempotency are retained. bKash remains disabled and is rejected by checkout; no payment success or paid status is simulated.
- **Database and storage:** Migrations were reviewed for RLS, grants, checkout functions, and storage policies. Their effective state on a hosted Supabase project was not independently verified. SQL integration tests were not run: the Supabase CLI and `psql` are unavailable, Docker is installed but its daemon is not running, and no disposable Supabase project was provided.
- **Dependencies:** `npm audit --audit-level=low` reported zero vulnerabilities.

## Validation performed

- `npm test` — 21 test files and 116 tests passed.
- `npm run lint` — passed.
- `npm run typecheck` — passed.
- `npm run build` — passed.
- `npm audit --audit-level=low` — zero vulnerabilities.
- `git diff --check` — passed.
- Local production-browser check: storefront and checkout rendered at mobile width; CSP nonce scripts were present; no page errors or CSP violations occurred; attempting to select disabled bKash displayed the expected message. The quote request returned 403 because the temporary test host was `http://127.0.0.1:3101` while local `NEXT_PUBLIC_SITE_URL` was `http://localhost:3000`. This is an expected same-origin rejection, not a production-origin test. No order was submitted.
- Quote-route unit test: a configured HTTPS site URL with a trailing slash accepts the browser-form `Origin` without a trailing slash. The test mocks the limiter and catalogue, uses an invalid empty item list to stop before catalogue access, and does not create an order. The actual Vercel production origin was not available to test.

## Environment variables

Set these in Vercel by environment scope. Never place server-only values in `NEXT_PUBLIC_*` variables.

| Variable | Classification | Production guidance |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public configuration | Production Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public key | Supabase anon/publishable key; RLS must protect data. |
| `NEXT_PUBLIC_SITE_URL` | Public configuration | Exact HTTPS production origin; also configure the matching Supabase Auth site URL and redirect allowlist. |
| `CHECKOUT_DATABASE_URL` | Server-only secret | Dedicated restricted database login with only the required checkout permissions. |
| `CHECKOUT_QUOTE_SECRET` | Server-only secret | Independent random secret of at least 32 bytes. |
| `CHECKOUT_RATE_LIMIT_SECRET` | Server-only secret | Different random secret of at least 32 bytes. Rate-limit records are stored in the database, not process memory. |
| `PAYMENT_PROVIDER` | Server-side setting | Keep `disabled`; COD does not require payment credentials. |
| `BKASH_ENVIRONMENT` | Server-only setting | Not needed for COD; leave unset until the real integration is approved. |
| `BKASH_BASE_URL` | Server-only setting | Not needed for COD; do not activate incomplete payment functionality. |
| `BKASH_APP_KEY` | Server-only secret | Not needed for COD; leave unset until a real integration is implemented. |
| `BKASH_APP_SECRET` | Server-only secret | Not needed for COD; leave unset until a real integration is implemented. |
| `BKASH_USERNAME` | Server-only secret | Not needed for COD; leave unset until a real integration is implemented. |
| `BKASH_PASSWORD` | Server-only secret | Not needed for COD; leave unset until a real integration is implemented. |
| `BKASH_RECONCILE_SECRET` | Server-only secret | Not needed while bKash is disabled. |

`SUPABASE_SERVICE_ROLE_KEY` is not required by the reviewed application source and should not be configured unless a separately reviewed server-side feature requires it.

## Remaining risks and manual verification

- Confirm the production Supabase project has all required migrations applied and that hosted RLS, grants, checkout-function permissions, and storage policies match the reviewed migrations. The queries and expected conditions below are required; do not disable RLS.
- Run the SQL integration tests against a disposable Supabase project. In particular, verify anonymous/private order access, owner-only admin actions, idempotent duplicate submissions, and order-status restrictions. No SQL test command was run because no safe test database or local Supabase runtime was available.
- Verify the actual Vercel environment variables, deployment scopes, HTTPS domain, Supabase Auth redirect allowlist, and owner MFA. These hosted settings were not accessible during this review. A wrong or missing `NEXT_PUBLIC_SITE_URL` will reject quote and order requests with 403.
- Review CSP console behavior on the deployed storefront, checkout, admin, login, and password-reset pages. The policy permits HTTPS images to preserve existing externally hosted product imagery.
- No production order was submitted. Verify COD creation and the admin Orders panel using staging data before launch. Confirm bKash remains disabled and server requests selecting it are rejected.

### Hosted Supabase checks

Run these read-only catalog queries in the intended Supabase project before launch. They inspect metadata only; do not use production customer/order rows for functional tests.

1. **Checkout role attributes**

   ```sql
   select rolname, rolsuper, rolcreatedb, rolcreaterole, rolinherit, rolcanlogin, rolbypassrls
   from pg_catalog.pg_roles
   where rolname = 'checkout_executor';
   ```

   Expected: exactly one `checkout_executor` role with no superuser, database/role creation, login, or RLS-bypass ability. Its migration also creates it as `NOINHERIT`.

2. **Restricted Vercel login membership**

   ```sql
   select member_role.rolname as member_role, granted_role.rolname as granted_role
   from pg_catalog.pg_auth_members membership
   join pg_catalog.pg_roles granted_role on granted_role.oid = membership.roleid
   join pg_catalog.pg_roles member_role on member_role.oid = membership.member
   where granted_role.rolname = 'checkout_executor';
   ```

   Expected: the dedicated restricted login used by `CHECKOUT_DATABASE_URL` is a member. No public, anon, authenticated, general-purpose, or superuser login should be given that membership. The application rejects obvious superuser-style connection usernames, but cannot verify this hosted role membership itself.

3. **RLS enabled and policies present**

   ```sql
   select namespace.nspname as schema_name, relation.relname as table_name,
          relation.relrowsecurity as rls_enabled,
          relation.relforcerowsecurity as force_rls
   from pg_catalog.pg_class relation
   join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
   where namespace.nspname = 'public'
     and relation.relname in (
       'profiles', 'categories', 'products', 'orders',
       'order_items', 'payment_attempts'
     )
   order by relation.relname;
   ```

   Expected: RLS enabled for all six tables. `force_rls` may be false for tables accessed by trusted function owners; do not treat that alone as a failure. Review the effective policies:

   ```sql
   select schemaname, tablename, policyname, roles, cmd, qual, with_check
   from pg_catalog.pg_policies
   where (schemaname = 'public'
          and tablename in ('profiles', 'categories', 'products', 'orders',
                            'order_items', 'payment_attempts'))
      or (schemaname = 'storage' and tablename = 'objects')
   order by schemaname, tablename, policyname;
   ```

   Expected: profiles are self-readable; public category/product reads are restricted to active rows; owner policies guard product/category writes and every order/order-item read or write. There must be no anonymous/customer policy granting order or payment-attempt access. Storage policies should be limited to the `product-images` bucket as described below.

4. **Table and function grants**

   ```sql
   select grantee, table_schema, table_name, privilege_type
   from information_schema.role_table_grants
   where table_schema in ('public', 'checkout_private')
     and table_name in ('profiles', 'categories', 'products', 'orders',
                        'order_items', 'payment_attempts',
                        'checkout_rate_windows', 'bkash_payment_state')
   order by table_schema, table_name, grantee, privilege_type;

   select grantee, privilege_type
   from information_schema.schema_privileges
   where schema_name = 'checkout_private'
   order by grantee, privilege_type;

   select routine_schema, routine_name, grantee, privilege_type
   from information_schema.routine_privileges
   where routine_schema = 'checkout_private'
     and routine_name in ('create_cod_checkout_order',
                          'consume_checkout_rate_limit')
   order by routine_name, grantee;
   ```

   Expected: anon/authenticated have no direct privileges on `payment_attempts` or `checkout_private` tables. Authenticated table grants on orders/order_items, if present as defined by the migration, must remain constrained by owner-only RLS. Only `checkout_executor` and the trusted function owner should be able to execute the COD-order and rate-limit functions; no `PUBLIC`, `anon`, or `authenticated` execute grant. In Supabase API settings, confirm `checkout_private` is not an exposed Data API schema.

5. **Storage bucket and object policies**

   ```sql
   select id, name, public, file_size_limit, allowed_mime_types
   from storage.buckets
   where id = 'product-images';
   ```

   Expected: one public-read product image bucket with a 5 MiB limit and only JPEG, PNG, and WebP allowed. The `storage.objects` policies must permit public `SELECT` only for this bucket; authenticated `INSERT`, `UPDATE`, and `DELETE` must require `public.is_owner()` and the allowed image extensions. Verify there are no broader overlapping policies. In staging, confirm anonymous/non-owner mutations fail and owner uploads obey both size and MIME restrictions.

6. **Access and checkout behavior tests**

   Run `supabase/tests/202611260001_cod_checkout_orders.sql` and the other migration SQL tests only against a disposable Supabase database after migrations are applied. Use staging test identities to verify a non-owner cannot read private orders, an owner can manage orders, duplicate idempotency keys do not create a second order, and status changes preserve COD inventory/payment rules. Never run fixture tests against production.

## Vercel deployment checklist

1. Apply the Supabase migrations to the intended production database, then manually verify RLS, grants, checkout executor membership, and storage bucket policies.
2. Configure the public Supabase URL/key and exact HTTPS `NEXT_PUBLIC_SITE_URL` in the appropriate Vercel scopes. It must match the browser's scheme, host, and port (normally HTTPS on the production hostname); the actual Vercel value was not available for verification.
3. Configure `CHECKOUT_DATABASE_URL` with a restricted login, and generate distinct random values for `CHECKOUT_QUOTE_SECRET` and `CHECKOUT_RATE_LIMIT_SECRET`. Keep all three server-only.
4. Set `PAYMENT_PROVIDER=disabled`. Do not add bKash credentials for COD launch.
5. Configure the production Supabase Auth site URL and exact redirect allowlist; verify the owner account and enable MFA.
6. Deploy only after explicit approval. Check response security headers and CSP in browser developer tools.
7. Smoke-test product browsing, direct product checkout, cart preservation, COD order creation in staging, guest checkout, admin order visibility, and disabled bKash. Do not create a production test order.
