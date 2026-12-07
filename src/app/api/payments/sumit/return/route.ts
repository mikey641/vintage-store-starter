import { NextRequest, NextResponse } from "next/server";
import { verifyAndSettle, markOrderFailed } from "@/lib/sumitVerify";
import { rateLimitOrDeny } from "@/lib/rateLimit";

/**
 * GET /api/payments/sumit/return?orderId=<uuid>&OG-PaymentID=<id>
 *
 * Sumit redirects the customer's browser here after they finish on the
 * hosted payment page. We never trust the query string: we call
 * /billing/payments/get/ server-side and only mark the order paid if
 * Sumit confirms ValidPayment=true and the amount matches.
 *
 * The customer-return path is the primary settle trigger. The IPN webhook
 * (server-to-server) acts as a fallback for customers who close the tab.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimitOrDeny(req, {
    bucket: "sumit-return",
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  const url = new URL(req.url);
  const orderId = url.searchParams.get("orderId");
  // Sumit echoes the payment id as OG-PaymentID. Accept lowercase too in
  // case a proxy normalizes header-style params.
  const paymentId =
    url.searchParams.get("OG-PaymentID") ||
    url.searchParams.get("og-paymentid");

  if (!orderId) {
    return NextResponse.redirect(new URL("/", req.url));
  }

  // Sumit didn't give us a payment id — customer bounced without paying
  // (closed the tab, clicked cancel, or hit our cancelRedirectUrl). Mark
  // the order failed and release its reservation so the stock is
  // immediately available to other buyers.
  if (!paymentId) {
    await markOrderFailed(orderId).catch((err) =>
      console.error("[sumit-return] markOrderFailed error:", err)
    );
    return NextResponse.redirect(
      new URL(`/order/${orderId}?failed=1`, req.url)
    );
  }

  try {
    const result = await verifyAndSettle(orderId, paymentId);

    if (result.kind === "paid") {
      return NextResponse.redirect(
        new URL(`/order/${orderId}?paid=1`, req.url)
      );
    }
    if (result.kind === "conflict") {
      // Payment arrived but items are already sold — verifyAndSettle
      // already flagged the order as needs_refund. Show the customer an
      // honest message; admin will process the refund.
      return NextResponse.redirect(
        new URL(`/order/${orderId}?conflict=1`, req.url)
      );
    }
    // mismatch / notfound / noop — Sumit says this payment didn't go
    // through. Flip the order to failed so state matches reality.
    await markOrderFailed(orderId).catch((err) =>
      console.error("[sumit-return] markOrderFailed error:", err)
    );
    return NextResponse.redirect(
      new URL(`/order/${orderId}?failed=1`, req.url)
    );
  } catch (err) {
    console.error("Sumit return verify error:", err);
    await markOrderFailed(orderId).catch((markErr) =>
      console.error("[sumit-return] markOrderFailed error:", markErr)
    );
    return NextResponse.redirect(
      new URL(`/order/${orderId}?failed=1`, req.url)
    );
  }
}
