# Zoot Times security review

## Executive summary

The source review found no confirmed Critical or High vulnerabilities. One Medium API resource-abuse gap and one Low security-header hardening gap were identified and fixed. This review did not access production systems, change production data, or deploy the application.

## Findings

| # | Severity | Location | Finding and status | Confidence |
|---|---|---|---|---|
| 1 | 🟡 MEDIUM | `src/app/api/checkout/quote/route.ts:17,30-64`; `src/lib/bkash/http.ts:76-103` | The public quote endpoint previously had no request-size cap or distributed rate limit. Fixed with a 16 KiB request limit and a database-backed limit of 30 requests per 10 minutes per address. | 9/10 |
| 2 | ⚪ LOW | `next.config.ts:20-23`; `src/proxy.ts:4-38` | Baseline defensive headers and a Content-Security-Policy were absent. Added baseline response headers and a per-request nonce CSP. A production browser check confirmed scripts hydrate under the policy without CSP errors. | 8/10 |

No confirmed Critical or High findings remain. The findings above describe the state before remediation; both are fixed in the current worktree.

## Review coverage and remediation

- **Secrets:** `.gitignore` excludes local environment files. No credential values were found in the reachable tracked Git objects or inspected public build assets. The ignored, untracked `.env.local` contains local environment credentials; values were not printed or copied. Rotate any credentials from it only if that file was shared or exposed. No service-role key is required by the application source; do not add one to Vercel.
- **Authentication and authorization:** Admin access is checked server-side using the authenticated Supabase identity and the owner profile. An added test confirms a non-owner cannot obtain an admin session or reach an admin data request. Guest checkout remains separate from admin authentication.
- **Rendering and input handling:** No unsafe HTML rendering or executable user-content sink was confirmed in the reviewed UI. Customer/product content uses React rendering. Checkout validates input and rechecks product data on the server.
- **Checkout integrity:** COD orders use the existing order-creation flow and database conventions. Server-side pricing, product availability, COD-only enforcement, and idempotency are retained. bKash remains disabled and is rejected by checkout; no payment success or paid status is simulated.
- **Database and storage:** Migrations were reviewed for RLS, grants, checkout functions, and storage policies. Their effective state on a hosted Supabase project was not independently verified. Database-backed integration tests were not run because no disposable Supabase test project was provided.
- **Dependencies:** `npm audit --audit-level=low` reported zero vulnerabilities.

## Validation performed

- `npm test` — 21 test files and 115 tests passed.
- `npm run lint` — passed.
- `npm run typecheck` — passed.
- `npm run build` — passed.
- `npm audit --audit-level=low` — zero vulnerabilities.
- `git diff --check` — passed.
- Local production-browser check: storefront and checkout rendered at mobile width; CSP nonce scripts were present; no page errors or CSP violations occurred; attempting to select disabled bKash displayed the expected message. The quote request returned 403 because the temporary test host did not match the configured `NEXT_PUBLIC_SITE_URL`. No order was submitted. Repeat this smoke check on a correctly configured staging domain.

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

- Confirm the production Supabase project has all required migrations applied and that hosted RLS, grants, checkout-function permissions, and storage policies match the reviewed migrations. Do not disable RLS.
- Run the SQL integration tests against a disposable Supabase project. In particular, verify anonymous/private order access, owner-only admin actions, idempotent duplicate submissions, and order-status restrictions.
- Verify the actual Vercel environment variables, deployment scopes, HTTPS domain, Supabase Auth redirect allowlist, and owner MFA. These hosted settings were not accessible during this review.
- Review CSP console behavior on the deployed storefront, checkout, admin, login, and password-reset pages. The policy permits HTTPS images to preserve existing externally hosted product imagery.
- No production order was submitted. Verify COD creation and the admin Orders panel using staging data before launch. Confirm bKash remains disabled and server requests selecting it are rejected.

## Vercel deployment checklist

1. Apply the Supabase migrations to the intended production database, then manually verify RLS, grants, checkout executor membership, and storage bucket policies.
2. Configure the public Supabase URL/key and exact HTTPS `NEXT_PUBLIC_SITE_URL` in the appropriate Vercel scopes.
3. Configure `CHECKOUT_DATABASE_URL` with a restricted login, and generate distinct random values for `CHECKOUT_QUOTE_SECRET` and `CHECKOUT_RATE_LIMIT_SECRET`. Keep all three server-only.
4. Set `PAYMENT_PROVIDER=disabled`. Do not add bKash credentials for COD launch.
5. Configure the production Supabase Auth site URL and exact redirect allowlist; verify the owner account and enable MFA.
6. Deploy only after explicit approval. Check response security headers and CSP in browser developer tools.
7. Smoke-test product browsing, direct product checkout, cart preservation, COD order creation in staging, guest checkout, admin order visibility, and disabled bKash. Do not create a production test order.
