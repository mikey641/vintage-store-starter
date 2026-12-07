/**
 * Shared constants for the admin CSRF protection scheme. Importable from
 * both client and server code — kept out of `csrf.ts` (which is
 * `server-only`) so client pages can reference the header name without
 * triggering the server-only build guard.
 *
 * See `src/lib/csrf.ts` for the rationale.
 */
export const ADMIN_CSRF_HEADER = "x-admin-action";
export const ADMIN_CSRF_EXPECTED = "1";

/**
 * Convenience: a `{ [header]: value }` object ready to spread into a
 * `fetch(..., { headers })` call on the client.
 */
export const ADMIN_CSRF_FETCH_HEADERS = {
  [ADMIN_CSRF_HEADER]: ADMIN_CSRF_EXPECTED,
} as const;
