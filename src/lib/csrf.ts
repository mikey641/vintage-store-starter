import "server-only";
import { ADMIN_CSRF_HEADER, ADMIN_CSRF_EXPECTED } from "@/lib/adminCsrf";

/**
 * CSRF protection for admin routes (server-side enforcement).
 *
 * The admin cookie is `SameSite=Lax`, which blocks CSRF for most request
 * shapes (subresource loads, cross-site XHR/fetch, any non-top-level nav).
 * The one gap Lax leaves open is a *top-level* cross-site form POST —
 * e.g. an attacker's page with a hidden <form action="/api/admin/..."
 * method="POST"> that auto-submits. Lax allows that cookie to ride along
 * on the top-level navigation, and the browser happily posts the form.
 *
 * The standard fix is a custom request header. Browsers will NOT let a
 * <form> (or an <img>, <link>, <script>, etc.) set arbitrary request
 * headers, and fetch()/XHR from a foreign origin triggers a CORS preflight
 * we don't answer — so only first-party JavaScript running on our own
 * origin can successfully attach `X-Admin-Action: 1`. Requiring that
 * header on state-changing routes closes the Lax gap.
 *
 * Enforced in two places:
 *   1. proxy.ts (edge), for a fast reject on every /api/admin/* request
 *      that isn't login/logout (see matcher).
 *   2. Each guarded route handler, via the `denied` return of
 *      `requireAdmin(req)` — per the Next 16 proxy guidance that auth
 *      must not depend on the proxy alone. CSRF is part of that auth.
 *
 * The header name/value constants live in `@/lib/adminCsrf` so client
 * code can reference them without pulling in server-only modules.
 */

/**
 * HTTP methods that are safe (no side effects) and therefore exempt from
 * the CSRF header requirement. Matches the RFC 9110 definition of "safe".
 */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Returns true if the request is an admin write that either isn't required
 * to have the CSRF header (safe method) or has it set correctly.
 */
export function hasValidCsrfHeader(
  method: string,
  headers: Headers
): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  return headers.get(ADMIN_CSRF_HEADER) === ADMIN_CSRF_EXPECTED;
}
