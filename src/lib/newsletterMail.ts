import "server-only";
import { Resend } from "resend";

/**
 * Newsletter mail sender — two surfaces:
 *
 *   1. `sendConfirmationEmail` — transactional double opt-in link. NO
 *      List-Unsubscribe headers; it's not marketing, and the recipient
 *      hasn't confirmed yet so we have nothing to suppress them from.
 *
 *   2. `sendBroadcastEmail` — marketing send to a confirmed, not-yet-
 *      unsubscribed subscriber. ALWAYS carries:
 *        - a visible unsubscribe link in the footer
 *        - List-Unsubscribe + List-Unsubscribe-Post headers (RFC 8058)
 *      Gmail (since Feb 2024) penalizes bulk senders without these; Apple
 *      Mail surfaces a one-tap unsubscribe when they're present. Same
 *      footer in every marketing message is also what Israeli Amendment
 *      40 requires.
 *
 * Provider is Resend. If `RESEND_API_KEY` isn't set (local dev without
 * outbound mail, preview deployments, etc.), we degrade to a console log
 * rather than crashing. For the broadcast path that's useful too — you
 * can dry-run a send and see the rendered URLs without spending credits.
 */

// Resend's free-tier fallback. Real sends should use a verified domain
// (newsletter@example.com) — this is here only so local dev without
// RESEND_FROM set doesn't crash.
const FROM_FALLBACK = "Vintage Store <onboarding@resend.dev>";

function siteBase(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
}

function confirmUrl(token: string): string {
  const qs = new URLSearchParams({ token }).toString();
  return `${siteBase()}/api/newsletter/confirm?${qs}`;
}

function unsubscribeUrl(token: string): string {
  const qs = new URLSearchParams({ token }).toString();
  return `${siteBase()}/api/newsletter/unsubscribe?${qs}`;
}

function renderConfirmHtml(url: string): string {
  // Inline styles only — email clients strip <style> blocks unpredictably.
  return `<!doctype html>
<html dir="rtl" lang="he">
  <body style="margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;color:#000000;">
    <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border:1px solid #ECECEC;border-radius:12px;padding:32px;">
      <h1 style="font-size:20px;margin:0 0 16px;">אישור הרשמה לרשימת התפוצה</h1>
      <p style="font-size:14px;line-height:1.6;margin:0 0 24px;color:#333333;">
        תודה על ההרשמה ל-Vintage Store. כדי להשלים את ההרשמה ולקבל עדכונים על קולקציות חדשות, אנא אשרו את כתובת האימייל שלכם בלחיצה על הכפתור:
      </p>
      <p style="margin:0 0 24px;">
        <a href="${url}" style="display:inline-block;padding:12px 24px;background:#000000;color:#FFFFFF;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">אישור הרשמה</a>
      </p>
      <p style="font-size:12px;line-height:1.6;margin:0 0 16px;color:#6B6B6B;">
        או העתיקו את הקישור הזה לדפדפן:<br/>
        <span dir="ltr" style="word-break:break-all;">${url}</span>
      </p>
      <p style="font-size:12px;line-height:1.6;margin:0;color:#6B6B6B;">
        אם לא נרשמתם, אפשר להתעלם מההודעה ולא יישמר דבר.
      </p>
    </div>
  </body>
</html>`;
}

function renderConfirmText(url: string): string {
  return [
    "אישור הרשמה לרשימת התפוצה של Vintage Store",
    "",
    "כדי להשלים את ההרשמה ולקבל עדכונים על קולקציות חדשות, אשרו את כתובת האימייל שלכם:",
    url,
    "",
    "אם לא נרשמתם, אפשר להתעלם מההודעה — שום דבר לא יישמר.",
  ].join("\n");
}

// Every broadcast gets the same footer. Keep it minimal — big "unsubscribe"
// footers hurt brand feel, small ones satisfy the legal requirement and
// keep deliverability clean.
function broadcastFooterHtml(unsubUrl: string): string {
  return `<hr style="border:none;border-top:1px solid #ECECEC;margin:32px 0 16px;"/>
<p style="font-size:11px;line-height:1.6;margin:0;color:#6B6B6B;text-align:center;" dir="rtl">
  קיבלתם הודעה זו כי נרשמתם לרשימת התפוצה של Vintage Store.
  <br/>
  <a href="${unsubUrl}" style="color:#6B6B6B;text-decoration:underline;">להסרה מרשימת התפוצה</a>
</p>`;
}

function broadcastFooterText(unsubUrl: string): string {
  return [
    "",
    "---",
    "קיבלתם הודעה זו כי נרשמתם לרשימת התפוצה של Vintage Store.",
    `להסרה: ${unsubUrl}`,
  ].join("\n");
}

// Wrap arbitrary admin-authored HTML in the same shell that the confirm
// email uses. The admin writes the *inner* HTML in the compose form; we
// don't try to sanitize it (admin is trusted) but we do ensure the
// unsubscribe footer is always present.
function wrapBroadcastHtml(innerHtml: string, unsubUrl: string): string {
  return `<!doctype html>
<html dir="rtl" lang="he">
  <body style="margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;color:#000000;">
    <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #ECECEC;border-radius:12px;padding:32px;">
      ${innerHtml}
      ${broadcastFooterHtml(unsubUrl)}
    </div>
  </body>
</html>`;
}

export async function sendConfirmationEmail(opts: {
  email: string;
  token: string;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const url = confirmUrl(opts.token);

  if (!apiKey) {
    console.warn(
      `[newsletter] RESEND_API_KEY not set — skipping send. Confirm URL: ${url}`
    );
    return;
  }

  const resend = new Resend(apiKey);
  const from = process.env.RESEND_FROM ?? FROM_FALLBACK;

  const { error } = await resend.emails.send({
    from,
    to: opts.email,
    subject: "אישור הרשמה לרשימת התפוצה - Vintage Store",
    html: renderConfirmHtml(url),
    text: renderConfirmText(url),
  });

  if (error) {
    throw new Error(`Resend send failed: ${error.name}: ${error.message}`);
  }
}

export interface BroadcastRecipient {
  email: string;
  unsubscribeToken: string;
}

export interface BroadcastContent {
  subject: string;
  /** Inner HTML — gets wrapped in the shell + footer. */
  html: string;
  /** Optional plaintext. If omitted, no text/plain part is sent. */
  text?: string;
}

/**
 * Send one marketing email to one recipient. Individual-send is required
 * (not Resend's `batch` API) because each message needs its own
 * List-Unsubscribe URL keyed to the recipient's token — a shared batch
 * would expose one unsubscribe link to multiple people.
 *
 * Returns `{ ok: true }` on success, `{ ok: false, error }` on failure so
 * the caller can tally and move on rather than aborting the whole blast.
 */
export async function sendBroadcastEmail(
  recipient: BroadcastRecipient,
  content: BroadcastContent
): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  const unsubUrl = unsubscribeUrl(recipient.unsubscribeToken);

  if (!apiKey) {
    console.warn(
      `[newsletter] dry run → ${recipient.email}\n  subject: ${content.subject}\n  unsub:   ${unsubUrl}`
    );
    return { ok: true };
  }

  const resend = new Resend(apiKey);
  const from = process.env.RESEND_FROM ?? FROM_FALLBACK;

  const html = wrapBroadcastHtml(content.html, unsubUrl);
  const text = content.text
    ? content.text + broadcastFooterText(unsubUrl)
    : undefined;

  try {
    const { error } = await resend.emails.send({
      from,
      to: recipient.email,
      subject: content.subject,
      html,
      ...(text ? { text } : {}),
      // RFC 8058 one-click unsubscribe. Gmail requires both headers to
      // offer the inbox-level unsubscribe button; Apple Mail honors
      // List-Unsubscribe alone. The mailto: fallback is for older
      // clients that don't support the https: method.
      headers: {
        "List-Unsubscribe": `<${unsubUrl}>, <mailto:hello@example.com?subject=unsubscribe>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    });

    if (error) {
      return { ok: false, error: `${error.name}: ${error.message}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
