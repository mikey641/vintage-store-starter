import "server-only";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

/**
 * Service-role Supabase client. **Server-only.**
 *
 * This client uses SUPABASE_SERVICE_ROLE_KEY, which bypasses all RLS
 * policies and column-level grants on every table. Never import it from
 * a file that can end up in the client bundle — the `server-only`
 * import above enforces that at build time.
 *
 * Use this in:
 *   - /api/admin/* route handlers
 *   - /api/webhooks/* route handlers
 *   - /api/checkout/route.ts (needs to reserve/update products + create
 *     orders under locks that public RLS won't allow)
 *   - Server Components in admin routes
 *
 * For public reads (homepage, product page, cart-check) use the anon
 * client exported from `@/lib/supabase`.
 */
function getAdminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url) {
    // Build-time / placeholder — same no-op fallback as the anon client.
    return createClient("https://placeholder.supabase.co", "placeholder");
  }

  if (serviceKey) {
    return createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  // Dev fallback: if SUPABASE_SERVICE_ROLE_KEY isn't set, degrade to the
  // anon key so `next dev` doesn't crash when a contributor hasn't copied
  // the full .env.local yet. Admin writes will fail under RLS, but reads
  // still work, which is enough for most local UI work. Loud warning on
  // boot so nobody ships this state to prod by accident.
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is not set — required for the admin client in production"
    );
  }
  console.warn(
    "[supabaseAdmin] SUPABASE_SERVICE_ROLE_KEY not set — falling back to anon key (dev only). Admin writes WILL fail under RLS."
  );
  return createClient(url, anonKey ?? "placeholder");
}

export const supabaseAdmin = getAdminClient();
