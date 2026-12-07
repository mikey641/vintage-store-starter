import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ADMIN_COOKIE_NAME, verifyAdminSession } from "@/lib/adminSession";
import { hasValidCsrfHeader } from "@/lib/csrf";

/**
 * Authoritative admin auth check for API route handlers.
 *
 * Pattern in each guarded handler:
 *
 *   const denied = await requireAdmin(req);
 *   if (denied) return denied;
 *
 * Returns a NextResponse (401/403/500) when the request should be rejected,
 * and `null` when it's authorized.
 *
 * Checks, in order:
 *   1. `ADMIN_SECRET` is set → otherwise 500 (fail closed).
 *   2. `admin_session` cookie verifies under the HMAC → otherwise 401.
 *   3. State-changing requests carry the `X-Admin-Action` CSRF header →
 *      otherwise 403. See `src/lib/csrf.ts` for the rationale.
 *
 * This is the *source of truth* for admin auth — the `proxy.ts` file does
 * an optimistic check at the edge for fast rejection, but per the Next 16
 * proxy guidance we do not trust the proxy alone: a matcher change or a
 * route refactor could silently remove proxy coverage, so every handler
 * must call this helper as well.
 *
 * `req` is required (not optional) so a future refactor that forgets to
 * pass it is a TypeScript error rather than a silent CSRF bypass.
 */
export async function requireAdmin(
  req: Request
): Promise<NextResponse | null> {
  if (!process.env.ADMIN_SECRET) {
    // Misconfiguration — fail closed rather than accidentally granting
    // access when the env var is missing.
    return NextResponse.json(
      { error: "Server misconfigured: ADMIN_SECRET not set" },
      { status: 500 }
    );
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;

  if (!verifyAdminSession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasValidCsrfHeader(req.method, req.headers)) {
    return NextResponse.json({ error: "CSRF check failed" }, { status: 403 });
  }

  return null;
}
