import { NextRequest, NextResponse } from "next/server";
import { rateLimitOrDeny } from "@/lib/rateLimit";
import { validateCoupon } from "@/lib/coupon";

/**
 * POST /api/coupons/validate
 *
 * Public endpoint used by the checkout page to show a real discount in
 * the UI before payment. Rate-limited so a brute-force code guesser
 * can't enumerate the coupon table.
 *
 * The checkout API route runs the same validation again before talking
 * to Sumit — this endpoint is purely cosmetic; the source of truth for
 * what the customer is charged is the server-side re-check at checkout.
 */
export async function POST(req: NextRequest) {
  const limited = rateLimitOrDeny(req, {
    bucket: "coupon-validate",
    limit: 20,
    windowMs: 10 * 60 * 1000,
  });
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as {
    code?: string;
    subtotal?: number;
    shipping_cost?: number;
  };

  if (typeof body.code !== "string" || typeof body.subtotal !== "number") {
    return NextResponse.json(
      { ok: false, error: "Invalid request" },
      { status: 400 }
    );
  }

  // shipping_cost is optional but required to validate a free_shipping
  // coupon. Default to 0 — equivalent to "pickup" — so the coupon library
  // can decide whether the coupon is meaningful for this cart.
  const shipping_cost =
    typeof body.shipping_cost === "number" && Number.isFinite(body.shipping_cost)
      ? body.shipping_cost
      : 0;

  const result = await validateCoupon(body.code, body.subtotal, shipping_cost);
  if (!result.ok) {
    // 200 + ok=false on purpose: the client renders the Hebrew error
    // inline; a 4xx would make the fetch wrapper treat it as a network
    // failure.
    return NextResponse.json({ ok: false, error: result.error });
  }

  return NextResponse.json({
    ok: true,
    code: result.coupon.code,
    discount_amount: result.discount_amount,
    discount_type: result.coupon.discount_type,
    discount_value: result.coupon.discount_value,
  });
}
