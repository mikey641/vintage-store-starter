import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getPayment } from "@/lib/sumit";
import { incrementCouponUsage } from "@/lib/coupon";
import { sendOrderConfirmation } from "@/lib/orderMail";

/**
 * Shared verification for both the browser-return handler and the IPN
 * webhook. Both paths carry a payment id we cannot trust (the customer /
 * attacker could spoof it), so we re-fetch the payment from Sumit and
 * check ValidPayment + amount before marking the order paid.
 *
 * Returns:
 *   - "paid":     order now marked paid (or already was — idempotent).
 *   - "mismatch": payment points at a different order, amount, or isn't
 *                 valid. Caller should treat as failure.
 *   - "notfound": order id doesn't exist.
 *   - "noop":     already in a terminal state we shouldn't touch.
 */
export type SumitVerifyResult =
  | { kind: "paid"; orderId: string }
  | { kind: "mismatch"; reason: string }
  | { kind: "notfound" }
  | { kind: "noop"; reason: string }
  // Payment succeeded on Sumit's side, but one or more items are already
  // sold to another order — classic "slow payer, someone else took it"
  // race. We record the payment (money really did arrive) but flag the
  // order as needs_refund so an admin can refund the customer via Sumit.
  | { kind: "conflict"; orderId: string; soldItemIds: string[] };

export async function verifyAndSettle(
  orderId: string,
  paymentId: string | number
): Promise<SumitVerifyResult> {
  const { data: order, error: orderErr } = await supabaseAdmin
    .from("orders")
    .select("id, payment_status, items, total, coupon_code")
    .eq("id", orderId)
    .single();
  if (orderErr || !order) return { kind: "notfound" };

  // Idempotent — repeat deliveries on a paid order are a no-op.
  if (order.payment_status === "paid") {
    return { kind: "paid", orderId: order.id };
  }

  const details = await getPayment(paymentId);
  const payment = details.Payment;

  if (!payment.ValidPayment) {
    return {
      kind: "mismatch",
      reason: payment.StatusDescription || "payment not valid",
    };
  }

  // Amount check. Sumit returns decimal shekels; our DB stores agorot.
  // Compare in agorot and allow a 1-agora rounding difference.
  const paymentAgorot = Math.round(payment.Amount * 100);
  if (Math.abs(paymentAgorot - order.total) > 1) {
    console.error(
      `[sumit-verify] amount mismatch: payment=${paymentAgorot} order=${order.total} (agorot)`
    );
    return { kind: "mismatch", reason: "amount mismatch" };
  }

  // Conflict check: the customer paid, but did they pay for items we can
  // still fulfill? Sumit doesn't know about our reservation window — if
  // the customer idled >15 min on the payment page, another buyer could
  // have swept in and completed their own purchase, marking the same
  // items `sold`. We can't un-sell those items; flag for manual refund.
  const { data: productRows } = await supabaseAdmin
    .from("products")
    .select("id, status")
    .in("id", order.items);

  const sold = (productRows ?? []).filter((p) => p.status === "sold");
  if (sold.length > 0) {
    await supabaseAdmin
      .from("orders")
      .update({
        payment_status: "needs_refund",
        payment_reference: String(payment.ID ?? paymentId),
      })
      .eq("id", order.id)
      .eq("payment_status", "pending");

    // Release any still-reservable items so they're available to others.
    const reservedIds = (productRows ?? [])
      .filter((p) => p.status === "reserved")
      .map((p) => p.id);
    if (reservedIds.length > 0) {
      await supabaseAdmin
        .from("products")
        .update({ status: "available", reserved_until: null })
        .in("id", reservedIds)
        .eq("status", "reserved");
    }

    console.error(
      `[sumit-verify] CONFLICT: order ${order.id} paid but items already sold: ${sold
        .map((p) => p.id)
        .join(", ")} — manual refund required`
    );
    return {
      kind: "conflict",
      orderId: order.id,
      soldItemIds: sold.map((p) => p.id),
    };
  }

  // No conflict: mark the order paid and flip its products to sold. Keep
  // the Sumit payment id as payment_reference so admins can trace it.
  // The conditional update (.eq payment_status = 'pending') makes this
  // race-safe — if the IPN webhook beat the browser-return to the punch,
  // our update affects 0 rows and we skip the coupon increment so the
  // counter isn't double-bumped.
  const { data: flipped, error: updateErr } = await supabaseAdmin
    .from("orders")
    .update({
      payment_status: "paid",
      payment_reference: String(payment.ID ?? paymentId),
    })
    .eq("id", order.id)
    .eq("payment_status", "pending")
    .select("id");
  if (updateErr) throw updateErr;

  const weJustFlipped = (flipped?.length ?? 0) > 0;

  await supabaseAdmin
    .from("products")
    .update({
      status: "sold",
      sold_at: new Date().toISOString(),
      reserved_until: null,
    })
    .in("id", order.items);

  // Bump the coupon's times_used counter exactly once per paid order.
  // If `weJustFlipped` is false, another path (the other settle handler)
  // already incremented; skipping here keeps the counter accurate.
  if (weJustFlipped && order.coupon_code) {
    await incrementCouponUsage(order.coupon_code).catch((err) =>
      console.error("[sumit-verify] couponincrement error:", err)
    );
  }

  // Customer-facing order confirmation email. Same `weJustFlipped` guard
  // so a duplicate webhook delivery doesn't double-mail the customer.
  // Fire-and-forget: confirmation mail is best-effort, never blocks the
  // settle response.
  if (weJustFlipped) {
    sendOrderConfirmation(order.id).catch((err) =>
      console.error("[sumit-verify] confirmation email error:", err)
    );
  }

  return { kind: "paid", orderId: order.id };
}

/**
 * Mark a pending order as failed and release its product reservations so
 * the stock is immediately available to other buyers. Idempotent — if the
 * order is already `paid` (webhook won a race) or already `failed`, this
 * is a no-op. Safe to call from cancel redirects, bounce-back handlers,
 * and any failure path where we know the payment won't complete.
 */
export async function markOrderFailed(orderId: string): Promise<void> {
  const { data: order } = await supabaseAdmin
    .from("orders")
    .select("id, payment_status, items")
    .eq("id", orderId)
    .single();
  if (!order) return;
  if (order.payment_status !== "pending") return;

  await supabaseAdmin
    .from("orders")
    .update({ payment_status: "failed" })
    .eq("id", order.id)
    .eq("payment_status", "pending");

  if (Array.isArray(order.items) && order.items.length > 0) {
    await supabaseAdmin
      .from("products")
      .update({ status: "available", reserved_until: null })
      .in("id", order.items)
      .eq("status", "reserved");
  }
}
