import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { rateLimitOrDeny } from "@/lib/rateLimit";

/**
 * Newsletter opt-out endpoint.
 *
 * Supports two shapes so we can satisfy both the visible footer link and
 * the RFC 8058 one-click header:
 *
 *   GET  /api/newsletter/unsubscribe?token=...  → flip + redirect to
 *        the success page. This is what a human clicking the footer
 *        link hits.
 *
 *   POST /api/newsletter/unsubscribe            → body has `token`.
 *        This is what Gmail / Apple Mail hit when the user taps the
 *        one-click unsubscribe button surfaced from the
 *        `List-Unsubscribe-Post: List-Unsubscribe=One-Click` header.
 *        Responds 200 with an empty body — no redirect, no HTML.
 *
 * No CSRF guard is needed for the POST: the token is unguessable (32
 * bytes of entropy) and the action is strictly idempotent — hitting it
 * twice leaves you in the same state. An attacker would have to already
 * know a subscriber's token, at which point they could just unsubscribe
 * the subscriber anyway. That matches Israeli Amendment 40 / GDPR's
 * expectation that opt-out be frictionless.
 */

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

async function unsubscribeByToken(token: string): Promise<boolean> {
  // One-shot update. `.eq("unsubscribe_token", token)` makes the match
  // exact; we don't worry about an already-unsubscribed row because
  // re-setting unsubscribed_at to "now" is a harmless idempotent op
  // (the row stays suppressed). We intentionally do NOT clear the token
  // on unsubscribe — if a resubscribe flow is ever added, the same
  // link in old archives should still work.
  const { data, error } = await supabaseAdmin
    .from("newsletter_subscribers")
    .update({ unsubscribed_at: new Date().toISOString() })
    .eq("unsubscribe_token", token)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Newsletter unsubscribe failed:", error.code);
    return false;
  }
  return !!data;
}

export async function GET(req: NextRequest) {
  const limited = rateLimitOrDeny(req, {
    bucket: "newsletter-unsubscribe",
    limit: 30,
    windowMs: 60 * 60 * 1000,
  });
  if (limited) return limited;

  const token = req.nextUrl.searchParams.get("token");
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
  const successUrl = `${siteUrl}/newsletter/unsubscribed`;
  const failureUrl = `${siteUrl}/newsletter/unsubscribed?err=1`;

  if (!token || !TOKEN_RE.test(token)) {
    return NextResponse.redirect(failureUrl, { status: 302 });
  }

  const ok = await unsubscribeByToken(token);
  return NextResponse.redirect(ok ? successUrl : failureUrl, { status: 302 });
}

/**
 * One-click POST for List-Unsubscribe-Post. Mail clients expect a
 * simple 200 OK — no body. A 4xx here gets the unsubscribe button
 * hidden in Gmail on subsequent sends, so we only 4xx on a genuinely
 * malformed token.
 */
export async function POST(req: NextRequest) {
  const limited = rateLimitOrDeny(req, {
    bucket: "newsletter-unsubscribe",
    limit: 30,
    windowMs: 60 * 60 * 1000,
  });
  if (limited) return limited;

  let token: string | null = null;

  // Gmail sends application/x-www-form-urlencoded; Apple Mail has been
  // observed sending empty bodies with the token in the query string.
  // Accept both, plus JSON for anything else we build on top of this.
  const ct = req.headers.get("content-type") ?? "";
  try {
    if (ct.includes("application/x-www-form-urlencoded")) {
      const form = await req.formData();
      const v = form.get("token");
      if (typeof v === "string") token = v;
    } else if (ct.includes("application/json")) {
      const body = (await req.json()) as { token?: unknown };
      if (typeof body.token === "string") token = body.token;
    }
  } catch {
    // Fall through to query-string fallback.
  }
  if (!token) token = req.nextUrl.searchParams.get("token");

  if (!token || !TOKEN_RE.test(token)) {
    return NextResponse.json({ error: "Invalid token" }, { status: 400 });
  }

  await unsubscribeByToken(token);
  // Always return 200 on a well-formed token, even if it didn't match a
  // row — we don't want to confirm/deny list membership.
  return new NextResponse(null, { status: 200 });
}
