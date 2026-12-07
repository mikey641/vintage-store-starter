import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { timingSafeEqual } from "node:crypto";
import {
  ADMIN_COOKIE_NAME,
  ADMIN_COOKIE_OPTIONS,
  issueAdminSession,
} from "@/lib/adminSession";
import { rateLimitOrDeny } from "@/lib/rateLimit";

export async function POST(req: NextRequest) {
  // Slow down credential-stuffing attempts: 10 tries per IP per 10 min.
  // Legit admins should get in on the first try; anything higher is an
  // attacker cycling passwords.
  const limited = rateLimitOrDeny(req, {
    bucket: "admin-login",
    limit: 10,
    windowMs: 10 * 60 * 1000,
  });
  if (limited) return limited;

  const { password } = (await req.json()) as { password?: string };

  const expected = process.env.ADMIN_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: "Server misconfigured: ADMIN_SECRET not set" },
      { status: 500 }
    );
  }

  // Constant-time compare the submitted password so an attacker can't
  // learn it byte-by-byte by timing the /login response.
  const provided = typeof password === "string" ? password : "";
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  const len = Math.max(a.length, b.length);
  const aPadded = Buffer.alloc(len);
  const bPadded = Buffer.alloc(len);
  a.copy(aPadded);
  b.copy(bPadded);
  const passwordOk =
    a.length === b.length && timingSafeEqual(aPadded, bPadded);

  if (!passwordOk) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Mint a fresh signed session token. We never put the raw ADMIN_SECRET
  // in the cookie — see src/lib/adminSession.ts for the rationale.
  const token = issueAdminSession();
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE_NAME, token, ADMIN_COOKIE_OPTIONS);

  return NextResponse.json({ ok: true });
}
