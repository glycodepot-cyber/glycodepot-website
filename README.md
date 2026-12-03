# GlycoDepot storefront

Next.js 16 (App Router) storefront for [glycodepot.com](https://glycodepot.com).
Catalog comes from **BysonHub**, payments from **Stripe** (created by BysonHub),
auth from **Clerk**. Hosted on Vercel.

> Migration in progress: when `DATABASE_URL` is configured, the storefront now
> reads the first-party GlycoDepot catalog database before using the legacy
> prebaked/BysonHub fallback. `/admin` provides the initial product editor.

## Getting started

```bash
npm install
npm run dev
```

Requires `.env.local` (never committed — see **Environment** below).

## Architecture

| Concern | Where | Notes |
| --- | --- | --- |
| Catalog source | `lib/api/bysonhub.ts` | BysonHub External Partner API. Server-only — the API key must never reach the browser. |
| BysonHub → domain mapping | `lib/api/bysonhub-map.ts` | Raw API shapes → `lib/cart/types.ts`. |
| Catalog data | `lib/data/catalog.json` | ~8.7 MB, **generated at build time** by `scripts/prebake-catalog.mjs` (runs on `prebuild`). Statically imported, so it must exist for the build to compile. |
| Catalog reads | `lib/cart/client.ts` | Prefers the prebake; falls back to the live API, then to mocks. |
| Checkout | `lib/cart/actions.ts` | Posts `product_id`/`variant_id`/`quantity` to BysonHub. **BysonHub computes the price** and returns a Stripe `payment_link`. |
| Auth | Clerk hosted Account Portal | `/my-account` redirects to `accounts.glycodepot.com`. Deliberately not embedded — the Clerk dashboard is configured for Account Portal mode. |

## Pricing semantics (important)

BysonHub's price fields do **not** follow WooCommerce conventions:

- `regular_price` → **what the customer actually pays**
- `compare_price` → **"Compare at price"** — the higher, struck-through figure
  (named `sale_price` until BysonHub renamed it on 2026-07-17; values unchanged)

Verified across the full catalog: of the 54 variants with `compare_price` set,
every one is *above* `regular_price`; none is a discount. The mappers guard on
`compare > price` regardless and drop anything that isn't, so a genuine discount
can never render as a struck-through price *below* the live price.

> ⚠️ **The pricing logic is duplicated** across `lib/api/bysonhub-map.ts`
> (TypeScript, runtime) and `scripts/prebake-catalog.mjs` (plain `.mjs`, build
> time — it cannot import the TS mapper). **Change both or neither.** They have
> silently drifted before.

## Catalog refresh

The site serves the build-time prebake, so **catalog changes only appear when the
site rebuilds**. Rebuilds happen on:

1. Any push to `main` (Vercel auto-deploy), or
2. The daily cron in `vercel.json` (`0 7 * * *`), which hits
   `/api/refresh-catalog` → fires `VERCEL_DEPLOY_HOOK_URL` → new build.

The cron is a **no-op unless `VERCEL_DEPLOY_HOOK_URL` is set**. On Vercel's Hobby
plan crons run at most **once per day** with **±59 min** precision, so a price
edit can take up to ~24 h to appear. Faster refresh requires the Pro plan.

## Environment

Set in Vercel project settings; locally in `.env.local` (gitignored).

| Variable | Purpose |
| --- | --- |
| `BYSONHUB_API_URL` / `BYSONHUB_API_KEY` | Catalog + order API. Server-only. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` | Clerk auth. |
| `NEXT_PUBLIC_SITE_URL` | Canonical URLs, OG tags, sitemap. |
| `VERCEL_DEPLOY_HOOK_URL` | Required for the refresh cron to do anything. |
| `CRON_SECRET` | Shared secret; `/api/refresh-catalog` rejects calls without it. |
| `DATABASE_URL` | Neon PostgreSQL connection string for the unified catalog. |
| `ADMIN_EMAILS` | Comma-separated Clerk email addresses allowed into `/admin`. |
| `CHECKOUT_PROVIDER` | `bysonhub` by default; set to `stripe` only in staging after Stripe is configured. |
| `STRIPE_SECRET_KEY` | Server-only Stripe test/live secret. Add in Vercel, never in Git. |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for `/api/stripe/webhook`. Add in Vercel. |

## Unified catalog migration

1. Provision Neon PostgreSQL in the Vercel Marketplace and set `DATABASE_URL`.
2. Set `ADMIN_EMAILS` to the GlycoDepot administrator email address.
3. Run a validation-only import:
   `npm run import:products -- /path/to/products-export.xlsx`
4. Apply the schema and import:
   `npm run import:products -- /path/to/products-export.xlsx --apply`
5. Verify `/admin`, product search, category pages and checkout before removing
   the BysonHub environment variables.

The importer merges the latest spreadsheet stock/pricing with the descriptions,
images and variants in `lib/data/catalog.json`. It deduplicates legacy cache
rows by stable BysonHub product ID and records each import checksum.

## Isolated staging rollout

Create a separate Vercel project from the migration branch. Configure
`NEXT_PUBLIC_SITE_URL=https://shukkoor.glycodepot.com`,
`ADMIN_EMAILS=glycodepot@gmail.com`, and a staging-only Neon database. The
production project and its BysonHub checkout remain unchanged.

Stripe is fail-closed and opt-in: add test-mode `STRIPE_SECRET_KEY` and
`STRIPE_WEBHOOK_SECRET`, register `/api/stripe/webhook`, and only then set
`CHECKOUT_PROVIDER=stripe`. Product IDs and prices are resolved again from the
database server-side before the Checkout Session is created; browser prices are
never trusted. Leave `CHECKOUT_PROVIDER=bysonhub` until these values exist.

## Notes

- `scripts/product-images/` is gitignored — ~98 MB of regenerable scratch output
  from the one-off image-migration scripts.
- CSP lives in `next.config.ts`. It must allow Clerk's custom domains and
  `worker-src 'self' blob:` — Cloudflare Turnstile spawns its bot-check worker
  from a `blob:` URL, and without it sign-up silently fails.

## Vendors (admin-only back office)

Every product has an owner: `products.vendor_id` → `vendors`. `NULL` means
GlycoDepot (admin); all products that existed before vendors stay that way.
New supplier listings are assigned to a vendor (GlycoNovo is seeded as
`vnd_glyconovo`). Vendors have no login; the storefront is unchanged.

- `/admin/vendors` (admins): company name, purchasing email (+ CC), assign
  listings by SKU. `/admin/products` has an owner filter, bulk "Assign owner",
  and an owner field on the editor, new-product form and CSV import.
- Vendor drafts: when a quote request, or a **paid** order, contains a vendor's
  products, the sales payload gets one draft email per vendor
  (`vendorRequests`: to, cc, subject, body, items). Drafts carry products,
  quantities and destination country only — never the customer's identity.
  They show on the admin quote/order pages with an "Open in email" button.

### CRM webhook

Set `CRM_WEBHOOK_URL` (and optionally `CRM_WEBHOOK_SECRET`) in Vercel. Every
quote request and order is POSTed as JSON (`lib/crm/webhook-event.ts`):

| Field | Meaning |
| --- | --- |
| `event` | `quote.received` or `order.paid` (unpaid checkouts are never sent as orders) |
| `customer`, `quote`, `order`, `product_details`, `notes`, `admin_url` | the request |
| `has_vendor_requests`, `vendor_request_count` | branch on these in the CRM |
| `vendor_email`, `vendor_cc`, `vendor_company`, `vendor_subject`, `vendor_body` | first vendor draft that has an email, flattened for simple automations |
| `vendor_requests[]` | every vendor draft (`to`, `cc`, `subject`, `body`, `ready`, `items`) |

Headers: `X-GlycoDepot-Event`, `X-GlycoDepot-Delivery` (`<id>:<version>`, use
for de-duplication), `X-GlycoDepot-Timestamp`, and with a secret
`X-GlycoDepot-Signature: sha256=HMAC_SHA256(secret, "<timestamp>.<body>")`.
Posts go out right after capture and retry with backoff from the hourly sync.
Enabling the webhook never replays quotes/orders saved before it existed.

Schema: `db/migrations/0006_vendors.sql`; the same DDL runs lazily from
`lib/vendors/schema.ts`, and webhook columns from `lib/crm/webhook.ts`.

## Checkout: paid-only orders and abandoned checkouts

- Starting checkout creates a **checkout** (ref `GD-CO-XXXXXXXX`), not an order.
  It gets an order number (#10010, …), appears under Admin → Orders, joins the
  customer's order history and reaches the CRM **only when Stripe confirms
  payment** (webhook, success page, or the sweep below — whichever is first).
- Going back and continuing again reuses the same checkout and payment
  (no duplicate orders).
- Every 15 minutes (`/api/ghl/sync` cron) checkouts unpaid for 30+ minutes
  (last 7 days) are checked with Stripe: a missed payment becomes a paid order;
  a checkout replaced by a newer one from the same email is marked
  *superseded*; the rest become **abandoned**.
- Each abandoned checkout is sent once to `CRM_WEBHOOK_URL` as
  `checkout.abandoned` (customer, cart, total, `recovery_url`,
  `followup_subject`, `followup_body`) and emailed to the sales inbox.
- `recovery_url` (`/checkout/resume/<id>?t=…`, valid 30 days, signed with
  `CHECKOUT_RECOVERY_SECRET` or `STRIPE_WEBHOOK_SECRET`) opens the payment form
  for that exact checkout. If they pay, the order is flagged *Recovered*.
- Admin → Orders has **Paid orders** and **Abandoned checkouts** tabs; the
  abandoned tab shows follow-up status, whether the link was opened, and the
  link itself.
