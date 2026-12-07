import { NextRequest, NextResponse } from "next/server";
import { verifyAndSettle } from "@/lib/sumitVerify";
import { rateLimitOrDeny } from "@/lib/rateLimit";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

/**
 * POST /api/webhooks/sumit?orderId=<uuid>
 *
 * Sumit can optionally POST a server-to-server notification to the IPNURL
 * we pass in beginredirect. This is a fallback for customers who complete
 * payment but close the tab before the browser-return redirect fires —
 * without this the order would sit in `pending` until the reservation TTL
 * expires and the cron job rolls products back to `available`.
 *
 * We don't trust the payload: we only accept the payment id from it (field
 * name varies — Sumit docs are thin, so we try the common ones) and
 * re-fetch via /billing/payments/get/ to verify. orderId comes from our
 * own query string so we can't be tricked into settling someone else's
 * order.
 */
export async function POST(req: NextRequest) {
  const limited = rateLimitOrDeny(req, {
    bucket: "sumit-webhook",
    limit: 120,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  try {
    const url = new URL(req.url);
    const orderId = url.searchParams.get("orderId");
    if (!orderId) {
      return NextResponse.json({ error: "Missing orderId" }, { status: 400 });
    }

    // The IPN body shape isn't rigidly documented; Sumit may send it as
    // JSON or form-encoded. Read as text first so we can parse either.
    const raw = await req.text();
    console.log("[sumit-webhook] payload:", raw);

    let paymentId: string | null = null;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      paymentId = pickPaymentId(parsed);
    } catch {
      const params = new URLSearchParams(raw);
      paymentId =
        params.get("OG-PaymentID") ||
        params.get("PaymentID") ||
        params.get("paymentId");
    }

    if (!paymentId) {
      // Also try the query string as a last resort.
      paymentId =
        url.searchParams.get("OG-PaymentID") ||
        url.searchParams.get("PaymentID");
    }

    if (!paymentId) {
      // We don't recognize the payload shape — common for Sumit's Bit
      // payments which use a different IPN format than card payments.
      // Return 200 (not 400) so Sumit doesn't email us monthly about
      // "failed to notify". The customer-return handler is the primary
      // settle trigger anyway; this webhook is a fallback. We do flag
      // pending orders loudly so they can be reconciled manually.
      const { data: order } = await supabaseAdmin
        .from("orders")
        .select("id, payment_status")
        .eq("id", orderId)
        .maybeSingle();

      if (order?.payment_status === "paid") {
        console.log(
          `[sumit-webhook] no payment id in body, but order ${orderId} already paid — no-op`
        );
        return NextResponse.json({ ok: true, kind: "noop" });
      }

      console.error(
        `[sumit-webhook] no payment id in body and order ${orderId} not paid (status=${order?.payment_status ?? "missing"}). Body was logged above — investigate manually.`
      );
      return NextResponse.json({ ok: true, kind: "unparsed" });
    }

    const result = await verifyAndSettle(orderId, paymentId);
    return NextResponse.json({ ok: true, kind: result.kind });
  } catch (err) {
    console.error("Sumit webhook error:", err);
    return NextResponse.json({ error: "Webhook failed" }, { status: 500 });
  }
}

function pickPaymentId(obj: Record<string, unknown>): string | null {
  const keys = ["OG-PaymentID", "PaymentID", "paymentId", "PaymentId", "ID", "Id"];
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" || typeof v === "number") return String(v);
  }
  // Sumit sometimes nests payloads under Data.Payment.ID.
  const data = obj.Data as Record<string, unknown> | undefined;
  if (data) {
    const payment = data.Payment as Record<string, unknown> | undefined;
    if (payment && (payment.ID || payment.Id)) {
      return String(payment.ID ?? payment.Id);
    }
  }
  return null;
}
