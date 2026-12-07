# Vintage Store Starter

A complete, Hebrew-first (RTL) online store for one-of-a-kind vintage and
second-hand clothing, built with Next.js 16, React 19, Tailwind CSS 4 and
Supabase. It started life as a real shop that has since closed; the code is
published here so someone can learn from it or build on it. All branding,
contact details and data have been replaced with placeholders.

## Features

- Storefront: catalog with gender/category navigation, filters (size, color,
  era, pattern, brand), search, product gallery, cart with live availability
  checks and timed reservations for single-unit items.
- Checkout: delivery or pickup, coupons (percent, fixed, free shipping),
  hosted payment page via SUMIT (Israel), order confirmation emails (Resend).
- Admin panel (`/admin`): products (single, bulk and photo-batch import),
  AI-assisted product analysis, size-tag OCR and pricing (Anthropic Claude),
  optional AI virtual try-on (FASHN AI), orders and refunds, coupons,
  inventory batches, newsletter with double opt-in, Google Analytics reports,
  store settings.
- Courier integration (LionWheel) with webhook + daily cron status polling.
- Accessibility widget (NagishLi), cookie consent, legal page templates
  (terms, privacy, accessibility statement) in Hebrew.
- Security: CSP headers, signed admin session cookie, CSRF checks, rate limits.

## Getting started

Requirements: Node.js 20+, a Supabase project.

```bash
npm install
cp .env.example .env.local   # fill in at least the "Required" block
```

Database: in the Supabase SQL editor run `supabase/schema.sql`, then
optionally `supabase/seed.sql` for a few fictional sample products and a
`WELCOME10` coupon. Create a public storage bucket named
`product-images` for product photos.

```bash
npm run dev     # http://localhost:3000, admin at /admin (password = ADMIN_SECRET)
npm run build
```

Every third-party integration (payments, courier, email, AI, analytics) is
optional; leave its env vars empty and the related features stay off.

## Customizing

- Store name, contact phone/WhatsApp and email are placeholders
  (`Vintage Store`, `972500000000`, `hello@example.com`); search and replace
  them, notably in `src/components/layout`, `src/lib/utils.ts` and the legal
  pages under `src/app`.
- The legal pages are templates, not legal advice. Have them reviewed for your
  own business.
- `scripts/` holds offline image-processing helpers (background removal,
  normalization) that read credentials from `.env.local`.

## License

MIT, see [LICENSE](LICENSE). Third-party assets under `public/` (jQuery,
NagishLi) keep their own licenses.
