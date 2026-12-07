import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { rateLimitOrDeny } from "@/lib/rateLimit";

/**
 * GET /api/newsletter/confirm?token=...
 *
 * Completes double opt-in: the subscriber clicks the link in their
 * confirmation email, we flip `confirmed_at` to now() and clear the
 * token so the link is single-use. The response is a 302 to a friendly
 * page rather than JSON, since this is opened in a browser tab.
 *
 * Rate-limited per IP to blunt anyone trying to brute-force a token —
 * 32 bytes of entropy makes that infeasible anyway, but the limiter
 * means they can't even probe at scale.
 *
 * Security notes:
 *   - GET is OK here because the token itself is unguessable and
 *     single-use; there's no CSRF impact (an attacker can't forge a
 *     victim-specific URL without already knowing the token).
 *   - We don't reveal whether the token matched, existed but was used,
 *     or never existed — all failures redirect to the same /newsletter/confirmed?err=1
 *     page. This avoids leaking list membership or token-state oracles.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimitOrDeny(req, {
    bucket: "newsletter-confirm",
    limit: 30,
    windowMs: 60 * 60 * 1000,
  });
  if (limited) return limited;

  const token = req.nextUrl.searchParams.get("token");
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
  const successUrl = `${siteUrl}/newsletter/confirmed`;
  const failureUrl = `${siteUrl}/newsletter/confirmed?err=1`;

  // Token shape check: base64url, 32 bytes → 43 chars. Reject anything
  // else without a DB round trip so scanners can't cost us queries.
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return NextResponse.redirect(failureUrl, { status: 302 });
  }

  // Atomic-ish: find a row that still has this token (i.e. not yet
  // confirmed — or re-subscribing after an unsubscribe) and flip it. If
  // the token was already used, confirm_token will be null and the update
  // matches zero rows — we treat that as a generic failure rather than
  // "already confirmed" to avoid a state oracle. We also clear
  // unsubscribed_at so re-subscribe via a new confirm link actually puts
  // the user back on the active list.
  const { data, error } = await supabaseAdmin
    .from("newsletter_subscribers")
    .update({
      confirmed_at: new Date().toISOString(),
      confirm_token: null,
      unsubscribed_at: null,
    })
    .eq("confirm_token", token)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Newsletter confirm failed:", error.code);
    return NextResponse.redirect(failureUrl, { status: 302 });
  }

  if (!data) {
    return NextResponse.redirect(failureUrl, { status: 302 });
  }

  return NextResponse.redirect(successUrl, { status: 302 });
}
