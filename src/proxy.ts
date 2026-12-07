// Next.js 16 Proxy (formerly Middleware).
//
// Two jobs, one file (Next 16 supports only one proxy per project):
//
// 1. Pre-launch site gate. When SITE_PASSWORD is set, every public request
//    is challenged with HTTP Basic Auth so the Vercel preview URL isn't
//    indexable / crawlable. Leave the env var unset in production to drop
//    the gate.
//
// 2. Admin API guard. Defense-in-depth check for `/api/admin/*` — the real
//    auth lives inside each route via `requireAdmin()`, per Next 16's note
//    that a matcher change can silently remove Proxy coverage.
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { ADMIN_COOKIE_NAME, verifyAdminSession } from "@/lib/adminSession";
import { hasValidCsrfHeader } from "@/lib/csrf";

// Sumit's servers can't present Basic Auth credentials, and the browser
// return handler is just a redirect target — both must be reachable
// without the site password. Keep this list tight.
const PUBLIC_BYPASS_PREFIXES = [
  "/api/webhooks/sumit",
  "/api/payments/sumit/return",
];

function isAdminApi(pathname: string): boolean {
  return (
    pathname.startsWith("/api/admin/") &&
    !pathname.startsWith("/api/admin/login") &&
    !pathname.startsWith("/api/admin/logout")
  );
}

function checkBasicAuth(req: NextRequest, password: string): boolean {
  const header = req.headers.get("authorization");
  if (!header?.startsWith("Basic ")) return false;
  try {
    const decoded = atob(header.slice("Basic ".length).trim());
    // Accept any username; we only care about the password half.
    const idx = decoded.indexOf(":");
    const supplied = idx >= 0 ? decoded.slice(idx + 1) : decoded;
    return supplied === password;
  } catch {
    return false;
  }
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Admin API: signed cookie + CSRF (unchanged from before the site gate).
  if (isAdminApi(pathname)) {
    const token = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
    if (!verifyAdminSession(token)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!hasValidCsrfHeader(req.method, req.headers)) {
      return NextResponse.json({ error: "CSRF check failed" }, { status: 403 });
    }
    return;
  }

  // Site-wide Basic Auth gate — only active when SITE_PASSWORD is set.
  const sitePassword = process.env.SITE_PASSWORD;
  if (!sitePassword) return;

  if (PUBLIC_BYPASS_PREFIXES.some((p) => pathname.startsWith(p))) return;

  if (!checkBasicAuth(req, sitePassword)) {
    return new NextResponse("Authentication required", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Vintage Store pre-launch"' },
    });
  }
}

export const config = {
  // Match everything except static assets and Next internals. The handler
  // above branches between the admin check and the site-wide gate.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|woff|woff2|ttf|eot|css|js|map)).*)",
  ],
};
