import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { requireAdmin } from "@/lib/requireAdmin";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { sendBroadcastEmail } from "@/lib/newsletterMail";

/**
 * POST /api/admin/newsletter/send
 *
 * Two modes:
 *
 *   { mode: "test", testEmail: "me@example.com", subject, html, text? }
 *     Sends exactly one message to `testEmail` using a freshly-minted
 *     placeholder unsubscribe token. The token isn't stored, so clicking
 *     unsubscribe in a test email simply fails gracefully on the confirm
 *     page — that's fine; the point of the test is to see layout and
 *     deliverability, not to actually unsubscribe anyone.
 *
 *   { mode: "broadcast", subject, html, text? }
 *     Fetches every active subscriber (confirmed_at NOT NULL AND
 *     unsubscribed_at NULL) and sends one email to each. Failures are
 *     tallied and returned; we do not abort the blast on a partial
 *     failure — a single bounced address shouldn't take the whole send
 *     with it.
 *
 * Concurrency: send in chunks of 10. Resend's rate limit on the free
 * tier is 2/sec but the paid tier (which the store will need anyway) is
 * higher; 10 in flight at once is a reasonable middle ground that
 * finishes a 500-subscriber list in a minute without risking throttling.
 *
 * This is destructive in the "you can't un-send a message" sense. There
 * is intentionally no scheduling or draft system — if the admin wants a
 * scheduled send we'll build that later. Simplicity first.
 */

const CHUNK_SIZE = 10;

interface Recipient {
  email: string;
  unsubscribe_token: string;
}

async function sendInChunks(
  recipients: Recipient[],
  subject: string,
  html: string,
  text?: string,
): Promise<{ sent: number; failed: number; errors: string[] }> {
  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (let i = 0; i < recipients.length; i += CHUNK_SIZE) {
    const chunk = recipients.slice(i, i + CHUNK_SIZE);
    const results = await Promise.all(
      chunk.map((r) =>
        sendBroadcastEmail(
          { email: r.email, unsubscribeToken: r.unsubscribe_token },
          { subject, html, text },
        ),
      ),
    );
    for (let j = 0; j < results.length; j++) {
      const res = results[j];
      if (res.ok) {
        sent++;
      } else {
        failed++;
        // Redact the address in the collected error summary — this
        // response might end up in a screenshot or bug report.
        const at = chunk[j].email.lastIndexOf("@");
        const redacted =
          at < 0 ? "<invalid>" : `***@${chunk[j].email.slice(at + 1)}`;
        errors.push(`${redacted}: ${res.error}`);
      }
    }
  }

  return { sent, failed, errors };
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  let body: {
    mode?: unknown;
    subject?: unknown;
    html?: unknown;
    text?: unknown;
    testEmail?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const mode = body.mode === "test" ? "test" : body.mode === "broadcast" ? "broadcast" : null;
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const html = typeof body.html === "string" ? body.html : "";
  const text = typeof body.text === "string" ? body.text : undefined;

  if (!mode) {
    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  }
  if (!subject || subject.length > 200) {
    return NextResponse.json(
      { error: "Subject is required (≤200 chars)" },
      { status: 400 },
    );
  }
  if (!html || html.length > 200_000) {
    return NextResponse.json(
      { error: "HTML body is required (≤200KB)" },
      { status: 400 },
    );
  }

  if (mode === "test") {
    const testEmail = typeof body.testEmail === "string" ? body.testEmail.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail) || testEmail.length > 254) {
      return NextResponse.json({ error: "Invalid test email" }, { status: 400 });
    }
    // Placeholder token — clicking unsubscribe in a test email hits the
    // real endpoint, which will neutrally fail because the token doesn't
    // match any row. That's the correct behavior for a test.
    const placeholderToken = randomBytes(32).toString("base64url");
    const result = await sendBroadcastEmail(
      { email: testEmail, unsubscribeToken: placeholderToken },
      { subject, html, text },
    );
    if (!result.ok) {
      return NextResponse.json(
        { error: `Send failed: ${result.error}` },
        { status: 502 },
      );
    }
    return NextResponse.json({ ok: true, mode: "test", sent: 1 });
  }

  // Broadcast mode.
  const { data, error } = await supabaseAdmin
    .from("newsletter_subscribers")
    .select("email, unsubscribe_token")
    .not("confirmed_at", "is", null)
    .is("unsubscribed_at", null);

  if (error) {
    console.error("Fetch active subscribers failed:", error.code);
    return NextResponse.json(
      { error: "Failed to load subscribers" },
      { status: 500 },
    );
  }

  const recipients = (data ?? []) as Recipient[];
  if (recipients.length === 0) {
    return NextResponse.json(
      { error: "No active subscribers to send to" },
      { status: 400 },
    );
  }

  const result = await sendInChunks(recipients, subject, html, text);
  return NextResponse.json({
    ok: true,
    mode: "broadcast",
    total: recipients.length,
    ...result,
  });
}
