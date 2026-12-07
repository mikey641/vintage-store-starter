import { createClient, SupabaseClient } from "@supabase/supabase-js";

/**
 * Anon Supabase client. Safe to import from anywhere — this file has no
 * `server-only` guard because client components legitimately need it for
 * public reads (cart checks, product lookups, etc).
 *
 * For service-role access (bypasses RLS and column grants), import
 * `supabaseAdmin` from `@/lib/supabaseAdmin` — that module is marked
 * `server-only` so it physically cannot end up in the client bundle.
 */
function getClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    // Return a no-op client during build / when env vars are missing
    return createClient("https://placeholder.supabase.co", "placeholder");
  }
  return createClient(url, key);
}

export const supabase = getClient();

/**
 * Column safelist for public queries against `products`.
 *
 * The `anon` role has column-level SELECT grants on exactly these columns
 * (see supabase/schema.sql). Sensitive operational fields — cost_price,
 * source, storage_location, reserved_until, sold_at — are intentionally
 * NOT granted, so PostgREST will reject any query that references them
 * via the anon key.
 *
 * Public pages should `.select(PUBLIC_PRODUCT_COLUMNS)` instead of "*" to
 * make the safelist explicit at the call site. Admin code uses
 * supabaseAdmin (service_role), which bypasses column grants entirely.
 */
export const PUBLIC_PRODUCT_COLUMNS =
  "id,slug,title_he,title_en,description_he,description_en,price," +
  "category,subcategory,size,size_bucket,size_estimated,cut,rise,tee_type," +
  "color_primary,color_secondary," +
  "brand,material,gender,style_era,pattern,condition,condition_notes," +
  "status,images,tags,created_at";
