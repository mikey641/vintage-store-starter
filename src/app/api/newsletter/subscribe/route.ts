import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { rateLimitOrDeny } from "@/lib/rateLimit";
import { sendConfirmationEmail } from "@/lib/newsletterMail";

// Covers 99%+ of real addresses without overreaching into edge cases
// like quoted locals or IDN domains that Postgres will accept anyway.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Reject header-injection / control-char payloads that our regex alone
// doesn't catch (\s only blocks whitespace, not NUL / \x01-\x08 / \x7f).
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

const ALLOWED_SOURCES = new Set(["home", "checkout"]);

// Same-origin check: the browser sets Origin on every POST, and cross-origin
// form submits set it to the attacker's origin (or null), never ours. We
// compare hostnames rather than full URLs so behind-a-proxy http/https
// confusion doesn't false-positive.
function isSameOriginPost(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host;
    const selfHost = req.headers.get("host") ?? new URL(req.url).host;
    return originHost === selfHost;
  } catch {
    return false;
  }
}

// Log the domain only — full email in logs would leak subscriber PII into
// whatever log aggregator we end up using.
function redact(email: string): string {
  const at = email.lastIndexOf("@");
  return at < 0 ? "<invalid>" : `***@${email.slice(at + 1)}`;
}

/**
 * POST /api/newsletter/subscribe
 *
 * Opt-in signup endpoint used by the homepage form and by the checkout
 * marketing checkbox. The response is intentionally the same whether the
 * email is new or already subscribed — we don't want to leak membership
 * to someone probing the list.
 *
 * Double opt-in: the row is inserted with a `confirm_token` and the
 * caller gets a confirmation email. `confirmed_at` stays null until they
 * click the link in that email — see /api/newsletter/confirm.
 *
 * Rate-limited per IP (10/hour) so a bored attacker can't use the form
 * to scrape "does this person shop here" signal, or to spam an arbitrary
 * address with confirmation emails.
 */
export async function POST(req: NextRequest) {
  // Same-origin gate: block CSRF-shaped form posts from other sites.
  // Our own homepage + checkout are the only legit callers.
  if (!isSameOriginPost(req)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const limited = rateLimitOrDeny(req, {
    bucket: "newsletter",
    limit: 10,
    windowMs: 60 * 60 * 1000,
  });
  if (limited) return limited;

  let body: { email?: unknown; source?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const rawEmail = typeof body.email === "string" ? body.email : "";
  const email = rawEmail.trim().toLowerCase();
  if (
    !EMAIL_RE.test(email) ||
    email.length > 254 ||
    CONTROL_CHAR_RE.test(email)
  ) {
    return NextResponse.json({ error: "כתובת אימייל לא תקינה" }, { status: 400 });
  }

  // Source is a soft tag — fall back to 'unknown' rather than rejecting,
  // so a future signup surface we forgot to whitelist still works.
  const rawSource = typeof body.source === "string" ? body.source : "";
  const source = ALLOWED_SOURCES.has(rawSource) ? rawSource : "unknown";

  // 32 bytes of entropy → 43 url-safe chars. Opaque to the client; only
  // the corresponding endpoint looks each up.
  //
  // Two separate tokens by design:
  //   - confirm_token is single-use and cleared on confirmation.
  //   - unsubscribe_token is long-lived; it appears in every future
  //     marketing email's List-Unsubscribe header and footer link.
  // Reusing one token for both would mean confirming an account also
  // handed you an unsubscribe URL, or that unsubscribing invalidated the
  // confirmation — neither of those couplings is desirable.
  const confirmToken = randomBytes(32).toString("base64url");
  const unsubscribeToken = randomBytes(32).toString("base64url");

  // Idempotent: first signup wins, active-subscriber duplicates are
  // silently swallowed. Unsubscribed rows get a fresh confirm_token so
  // the user can re-opt-in via a new double-opt-in email. We intentionally
  // do NOT re-send to rows that are still actively subscribed — that's
  // the anti-enumeration contract AND it stops the form from being used
  // as a mail relay to flood someone else's inbox.
  const { error } = await supabaseAdmin
    .from("newsletter_subscribers")
    .insert({
      email,
      source,
      confirm_token: confirmToken,
      unsubscribe_token: unsubscribeToken,
    })
    .select()
    .single();

  if (error && error.code !== "23505") {
    // Anything other than a unique-violation is a real server issue.
    console.error("Newsletter subscribe failed:", redact(email), error.code);
    return NextResponse.json({ error: "שגיאה בהרשמה" }, { status: 500 });
  }

  if (!error) {
    // Fresh insert — send confirmation email for double opt-in.
    try {
      await sendConfirmationEmail({ email, token: confirmToken });
    } catch (e) {
      console.error("Newsletter confirm email failed:", redact(email), e);
    }
  } else {
    // Duplicate email. Only resend confirmation if the existing row is
    // currently unsubscribed — that's the re-subscribe path. Mint a new
    // confirm_token so the click can distinguish a fresh opt-in from a
    // stale link, and so the confirm endpoint can safely clear
    // unsubscribed_at on success.
    const { data: existing } = await supabaseAdmin
      .from("newsletter_subscribers")
      .select("id, unsubscribed_at")
      .eq("email", email)
      .maybeSingle();

    if (existing && existing.unsubscribed_at !== null) {
      const { error: updateErr } = await supabaseAdmin
        .from("newsletter_subscribers")
        .update({ confirm_token: confirmToken })
        .eq("id", existing.id);

      if (!updateErr) {
        try {
          await sendConfirmationEmail({ email, token: confirmToken });
        } catch (e) {
          console.error("Newsletter confirm email failed:", redact(email), e);
        }
      } else {
        console.error(
          "Newsletter re-subscribe token update failed:",
          redact(email),
          updateErr.code,
        );
      }
    }
  }

  return NextResponse.json({ ok: true });
}
