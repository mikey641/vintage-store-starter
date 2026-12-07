-- Vintage Store — Supabase Schema
-- Run this in the Supabase SQL editor

-- Enable UUID extension
create extension if not exists "pgcrypto";

-- Products
create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title_he text not null,
  title_en text,
  description_he text,
  description_en text,
  price integer not null, -- agorot (₪ x 100)
  category text not null, -- top, bottom, dress, skirt, jacket, accessory, shoes
  subcategory text,
  size text, -- raw tag size, verbatim (e.g. "W28 L32", "6 S/C", "M")
  size_bucket text, -- unified filter value: letter (XS..XXL / "S-M") or EU number ("38") or "ONE SIZE"
  size_estimated boolean not null default false, -- true = no label size; size_bucket is an AI estimate (shows "מידה משוערת")
  cut text, -- גזרה — leg shape for bottoms (סקיני/ישר/בוטקאט/...)
  rise text, -- מותן — rise for bottoms (נמוך/בינוני/גבוה)
  tee_type text, -- סוג — t-shirt type (ממותג/אנימה/גרפי/...)
  color_primary text,
  color_secondary text,
  brand text,
  material text,
  gender text default 'women', -- women, men, unisex
  style_era text, -- y2k, 90s, 80s, 70s, vintage, modern
  pattern text, -- solid, striped, floral, graphic, plaid, animal-print, tie-dye, other
  condition text default 'A', -- A, B
  condition_notes text,
  storage_location text, -- e.g. "A3" = rack A, shelf 3
  source text, -- italy, thailand, local
  cost_price integer, -- agorot
  bg_removed boolean not null default true, -- false = raw hanger bg, needs scripts/fix-hanger-images.ts (admin-only, not anon)
  status text default 'available', -- available, reserved, sold, unlisted
  reserved_until timestamptz, -- when a checkout hold expires (null = not held)
  images text[] default '{}', -- array of image URLs
  original_images text[], -- pre-bg-removal backup (admin-only, not anon); fix-hanger-images.ts snapshots once
  tags text[] default '{}',
  created_at timestamptz default now(),
  sold_at timestamptz
);

create index if not exists products_reserved_until_idx
  on products(reserved_until)
  where status = 'reserved';

-- Auto-release reservations whose timer ran out and whose order was not paid.
-- Scheduled via pg_cron every minute (see migration add_reservation_timeout).
create or replace function public.release_expired_reservations()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $func$
declare
  released_count integer;
begin
  with to_release as (
    select p.id
    from products p
    where p.status = 'reserved'
      and p.reserved_until is not null
      and p.reserved_until < now()
      and not exists (
        select 1
        from orders o
        where o.items @> array[p.id]
          and o.payment_status = 'paid'
      )
  )
  update products
  set status = 'available',
      reserved_until = null
  where id in (select id from to_release);

  get diagnostics released_count = row_count;
  return released_count;
end;
$func$;

-- Orders
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  order_number serial,
  customer_name text not null,
  customer_phone text not null,
  customer_email text,
  shipping_address jsonb not null, -- {street, city, postal_code}
  billing_address jsonb, -- {street, city, postal_code} — null means "same as shipping"
  items uuid[] not null, -- array of product IDs
  subtotal integer not null, -- agorot
  shipping_cost integer default 3000, -- ₪30
  total integer not null, -- agorot
  vat_amount integer,
  payment_status text default 'pending', -- pending, paid, failed, refunded
  payment_reference text,
  fulfillment_status text default 'new', -- new, packing, shipped, delivered
  tracking_number text,
  courier text,
  notes text,
  created_at timestamptz default now(),
  shipped_at timestamptz,
  delivered_at timestamptz
);

-- Idempotent patch for existing databases: add billing_address if the
-- column doesn't exist yet. create-table-if-not-exists above won't add
-- new columns to a pre-existing orders table.
alter table orders add column if not exists billing_address jsonb;

-- Coupon columns. `discount_amount` is the absolute agorot value applied
-- to the order at checkout — even percent coupons get resolved to a
-- concrete amount here so refunds and history don't depend on the
-- coupon row staying unchanged.
alter table orders add column if not exists coupon_code text;
alter table orders add column if not exists discount_amount integer not null default 0;

-- Coupons / discount codes
--
-- `discount_value` is overloaded by `discount_type`:
--   - percent        → integer 1-100 representing a percentage off subtotal
--   - fixed_amount   → agorot off the subtotal (e.g. 5000 = ₪50 off)
--   - free_shipping  → unused (stored as 0); the discount applied at
--                      checkout equals the order's shipping_cost
--
-- `times_used` is incremented atomically when an order is marked paid
-- (see verifyAndSettle). `max_uses` null = unlimited.
create table if not exists coupons (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  discount_type text not null check (discount_type in ('percent', 'fixed_amount', 'free_shipping')),
  discount_value integer not null check (
    (discount_type = 'percent' and discount_value between 1 and 100) or
    (discount_type = 'fixed_amount' and discount_value > 0) or
    (discount_type = 'free_shipping' and discount_value = 0)
  ),
  active boolean not null default true,
  expires_at timestamptz,
  max_uses integer check (max_uses is null or max_uses > 0),
  times_used integer not null default 0,
  min_subtotal integer check (min_subtotal is null or min_subtotal >= 0),
  notes text,
  created_at timestamptz not null default now()
);

-- Backfill existing databases: relax the check constraints if they were
-- created under the original (percent + fixed_amount only) schema. The
-- drop/add pair is idempotent — drops succeed if the constraint exists
-- under either name, then we re-add the broader version.
--
-- `coupons_check` is the Postgres-auto-named inline check from the
-- original create-table — must be dropped before the table will accept
-- discount_type = 'free_shipping' rows.
alter table coupons drop constraint if exists coupons_check;
alter table coupons drop constraint if exists coupons_discount_type_check;
alter table coupons add constraint coupons_discount_type_check
  check (discount_type in ('percent', 'fixed_amount', 'free_shipping'));
alter table coupons drop constraint if exists coupons_discount_value_check;
alter table coupons add constraint coupons_discount_value_check
  check (
    (discount_type = 'percent' and discount_value between 1 and 100) or
    (discount_type = 'fixed_amount' and discount_value > 0) or
    (discount_type = 'free_shipping' and discount_value = 0)
  );

create index if not exists coupons_code_idx on coupons(code);
create index if not exists coupons_active_idx on coupons(active) where active = true;

alter table coupons enable row level security;

-- Coupon rows live entirely server-side. The validate endpoint uses the
-- service role to look them up; clients never see the table directly.
do $$
begin
  if not exists (
    select 1 from pg_policies where tablename = 'coupons' and policyname = 'No public coupon access'
  ) then
    create policy "No public coupon access" on coupons for all using (false);
  end if;
end$$;

-- Idempotent patch: pickup (source) address columns used by the
-- LionWheel shipping integration. Read by /api/admin/orders/[id]
-- before calling createTask so the source section is always populated.
alter table site_settings add column if not exists pickup_name text;
alter table site_settings add column if not exists pickup_phone text;
alter table site_settings add column if not exists pickup_email text;
alter table site_settings add column if not exists pickup_city text;
alter table site_settings add column if not exists pickup_street text;
alter table site_settings add column if not exists pickup_number text;
alter table site_settings add column if not exists pickup_apartment text;
alter table site_settings add column if not exists pickup_floor text;
alter table site_settings add column if not exists pickup_zip text;
alter table site_settings add column if not exists pickup_notes text;

-- Order refunds — history of credit notes / refunds issued against an
-- order. One order can have many partial refunds; the order's
-- payment_status flips to 'refunded' when the sum of refunds reaches
-- the order total.
--
-- `mode` records what triggered this refund so admin reports can
-- distinguish a goodwill credit from a returned-item refund.
-- `items_returned_to_stock` is the subset of order items that were
-- physically returned and re-listed (vs items the customer keeps after
-- a goodwill refund).
create table if not exists order_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  amount integer not null check (amount > 0), -- agorot
  mode text not null check (mode in ('full', 'items', 'amount')),
  reason text,
  items_refunded uuid[] not null default '{}',
  items_returned_to_stock uuid[] not null default '{}',
  shipping_refunded boolean not null default false,
  sumit_document_id text,
  created_at timestamptz not null default now()
);

create index if not exists order_refunds_order_id_idx on order_refunds(order_id);

-- Reverse-logistics: when a refund also books a LionWheel pickup from
-- the customer back to the store, the return task's tracking lives here.
alter table order_refunds add column if not exists return_tracking_link text;
alter table order_refunds add column if not exists return_public_id text;
-- CreditGuy gateway transaction id for the actual card refund
-- (TransactionType=51 / Credit via /creditguy/gateway/transaction/).
alter table order_refunds add column if not exists sumit_transaction_id text;

alter table order_refunds enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where tablename = 'order_refunds' and policyname = 'No public refund access'
  ) then
    create policy "No public refund access" on order_refunds for all using (false);
  end if;
end$$;

-- Inventory batches
create table if not exists inventory_batches (
  id uuid primary key default gen_random_uuid(),
  source text not null, -- italy, thailand, local
  supplier text,
  date_received date,
  total_kg numeric,
  total_pieces integer,
  total_cost integer, -- agorot
  shipping_cost integer, -- agorot
  customs_cost integer, -- agorot
  notes text,
  created_at timestamptz default now()
);

-- Indexes
create index if not exists products_status_idx on products(status);
create index if not exists products_category_idx on products(category);
create index if not exists products_gender_idx on products(gender);
create index if not exists products_created_at_idx on products(created_at desc);
create index if not exists orders_created_at_idx on orders(created_at desc);

-- Row Level Security
alter table products enable row level security;
alter table orders enable row level security;
alter table inventory_batches enable row level security;

-- Products: public read for available items
create policy "Public can read available products"
  on products for select
  using (status = 'available');

-- Column-level masking: anon/authenticated must not see cost_price,
-- source, storage_location, reserved_until, or sold_at. These are
-- operational/financial data, not customer-facing. Admin API routes
-- use the service_role client, which bypasses column grants.
--
-- PostgREST respects column-level privileges, so .select("*") from
-- the anon key will quietly drop the masked columns. The public
-- page/shop queries additionally list columns explicitly as a
-- belt-and-suspenders measure.
revoke select on table public.products from anon, authenticated;
grant select (
  id, slug, title_he, title_en, description_he, description_en,
  price, category, subcategory, size, size_bucket, size_estimated,
  cut, rise, tee_type, color_primary, color_secondary, brand, material,
  gender, style_era, pattern, condition, condition_notes, status,
  images, tags, created_at
) on table public.products to anon, authenticated;

-- Idempotent patch for existing DBs (column added after first deploy).
alter table products add column if not exists size_bucket text;
grant select (size_bucket) on table public.products to anon, authenticated;
create index if not exists products_size_bucket_idx
  on products(size_bucket) where size_bucket is not null;

-- Storefront filter attributes (migration add_cut_rise_tee_type_columns).
alter table products add column if not exists cut text;
alter table products add column if not exists rise text;
alter table products add column if not exists tee_type text;
grant select (cut, rise, tee_type)
  on table public.products to anon, authenticated;
create index if not exists products_cut_idx
  on products(cut) where cut is not null;
create index if not exists products_rise_idx
  on products(rise) where rise is not null;
create index if not exists products_tee_type_idx
  on products(tee_type) where tee_type is not null;

-- Background-removal flag (migration add_bg_removed_flag). Default TRUE
-- so only the batch importer's raw items (inserted with false) are
-- flagged. Deliberately NOT granted to anon/authenticated — the
-- storefront never reads it.
alter table products
  add column if not exists bg_removed boolean not null default true;
create index if not exists products_bg_removed_idx
  on products(bg_removed) where bg_removed = false;

-- Pre-bg-removal image backup (migration add_original_images_backup).
-- Admin-only; deliberately NOT granted to anon.
alter table products add column if not exists original_images text[];

-- AI size-estimate flag (migration add_size_estimated_flag).
-- Public-readable — the storefront renders "מידה משוערת" + a note.
alter table products
  add column if not exists size_estimated boolean not null default false;
grant select (size_estimated)
  on table public.products to anon, authenticated;

-- Orders: no public access (admin only via service role)
create policy "No public order access"
  on orders for all
  using (false);

-- Inventory batches: supplier/cost data, admin-only via service role
create policy "No public inventory batch access"
  on inventory_batches for all
  using (false);

-- Storage bucket for product images
-- Run in Supabase dashboard: Storage → New bucket → "product-images" → Public
--
-- Configuration (verified via audit, keep these settings):
--   public             = true    (anyone can GET object URLs via the Storage CDN)
--   file_size_limit    = 10485760 (10 MB, matches src/lib/imageUpload.ts)
--   allowed_mime_types = image/jpeg, image/png, image/webp, image/gif
--                        (gif is allowed bucket-side but blocked by the
--                         app-level check in src/lib/imageUpload.ts; the
--                         bucket list is the looser upper bound)
--
-- Access model (do NOT add storage.objects policies — the absence of
-- policies is what makes this secure):
--   - RLS is enabled on storage.objects (Supabase default).
--   - There are ZERO policies on storage.objects for this project, so
--     `authenticated` and `anon` are denied every write/read/delete by
--     default. No anonymous uploads are possible.
--   - The only thing that writes to the bucket is our Next.js server code
--     via `supabaseAdmin` (service_role key), which bypasses RLS. The
--     service_role key lives in SUPABASE_SERVICE_ROLE_KEY and is never
--     exposed to the browser (see src/lib/supabaseAdmin.ts with its
--     `import "server-only"` guard).
--   - Public GET is served by the CDN purely because public=true on the
--     bucket — it does NOT go through storage.objects policies, so
--     leaving the policy list empty does not break image display.
--
-- If you ever need to let anon users upload (we don't), add an INSERT
-- policy scoped to bucket_id='product-images' with a strict path prefix.
-- Do NOT grant a blanket anon write.

-- Newsletter subscribers — opt-in email list collected from the homepage
-- signup form and the checkout marketing checkbox. Only the service role
-- ever touches this table; RLS is on with no policies so anon is denied.
create table if not exists newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  source text not null default 'unknown', -- home | checkout | unknown
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  -- Double opt-in: confirm_token is minted on signup, cleared when the
  -- subscriber clicks the link in the confirmation email.
  confirmed_at timestamptz,
  confirm_token text,
  -- Permanent opt-out token; appears in every future marketing email's
  -- List-Unsubscribe header and footer link.
  unsubscribe_token text not null,
  unsubscribed_at timestamptz
);

create unique index if not exists newsletter_subscribers_confirm_token_key
  on newsletter_subscribers (confirm_token)
  where confirm_token is not null;

create unique index if not exists newsletter_subscribers_unsubscribe_token_key
  on newsletter_subscribers (unsubscribe_token)
  where unsubscribe_token is not null;

alter table newsletter_subscribers enable row level security;
