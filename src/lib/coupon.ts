// Coupon validation + discount calculation.
//
// Shared between the public `/api/coupons/validate` endpoint (which the
// checkout client calls to show the discount in the UI) and the checkout
// API route (which re-runs the same logic server-side before talking to
// Sumit — never trust the client about the price).

import "server-only";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import type { Coupon } from "@/lib/types";

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export type CouponValidation =
  | {
      ok: true;
      coupon: Coupon;
      /** Agorot to subtract from the cart. For percent/fixed it comes off
       *  the subtotal; for free_shipping it equals the order's shipping
       *  cost (so the total drops by exactly the shipping line). */
      discount_amount: number;
    }
  | { ok: false; error: string };

/**
 * Look up a coupon and decide if it can be applied to a given cart.
 *
 * - `subtotal` is the cart subtotal in agorot (products only).
 * - `shipping_cost` is the agorot the customer would otherwise pay for
 *   delivery. Pass 0 for pickup orders. Only consulted for free_shipping
 *   coupons — for percent/fixed_amount it has no effect.
 * - Error messages are Hebrew and customer-facing.
 */
export async function validateCoupon(
  rawCode: string,
  subtotal: number,
  shipping_cost = 0
): Promise<CouponValidation> {
  const code = normalizeCode(rawCode);
  if (!code) {
    return { ok: false, error: "יש להזין קוד הנחה" };
  }

  const { data, error } = await supabaseAdmin
    .from("coupons")
    .select(
      "id, code, discount_type, discount_value, active, expires_at, max_uses, times_used, min_subtotal, notes, created_at"
    )
    .eq("code", code)
    .maybeSingle();

  if (error) {
    console.error("[coupon] lookup error:", error);
    return { ok: false, error: "שגיאה בבדיקת קוד ההנחה" };
  }

  if (!data) {
    return { ok: false, error: "קוד הנחה לא תקין" };
  }

  const coupon = data as Coupon;

  if (!coupon.active) {
    return { ok: false, error: "קוד הנחה לא תקין" };
  }

  if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
    return { ok: false, error: "פג תוקפו של קוד ההנחה" };
  }

  if (coupon.max_uses != null && coupon.times_used >= coupon.max_uses) {
    return { ok: false, error: "קוד ההנחה נוצל במלואו" };
  }

  if (coupon.min_subtotal != null && subtotal < coupon.min_subtotal) {
    const min = (coupon.min_subtotal / 100).toFixed(0);
    return {
      ok: false,
      error: `יש להגיע להזמנה של ₪${min} לפחות כדי להשתמש בקוד זה`,
    };
  }

  if (coupon.discount_type === "free_shipping") {
    if (shipping_cost <= 0) {
      // Pickup orders already pay nothing for shipping — applying a
      // free-shipping coupon here would silently resolve to 0 off, which
      // looks broken in the UI. Reject with a clear message.
      return {
        ok: false,
        error: "קוד זה תקף רק להזמנות עם משלוח",
      };
    }
    return { ok: true, coupon, discount_amount: shipping_cost };
  }

  const raw =
    coupon.discount_type === "percent"
      ? Math.round((subtotal * coupon.discount_value) / 100)
      : coupon.discount_value;

  // Never let a discount exceed the subtotal — a fixed ₪200 coupon on a
  // ₪150 cart settles to ₪150 off (free items), not -₪50.
  const discount_amount = Math.min(Math.max(0, raw), subtotal);

  return { ok: true, coupon, discount_amount };
}

/**
 * Atomically increment `times_used` for a coupon, but only if there's
 * still capacity. Returns whether the increment landed.
 *
 * Two near-simultaneous orders using the last-allowed use of a coupon
 * could both pass validation; this is the choke point that picks the
 * winner — the loser's row count is 0 and the caller logs that the
 * coupon was applied beyond capacity (the order keeps the discount it
 * was issued because we already charged the customer).
 *
 * Pass `code` as already-normalized uppercase.
 */
export async function incrementCouponUsage(code: string): Promise<boolean> {
  // Fetch first to keep this in one query for max_uses=null (unlimited)
  // — there's no "increment with conditional cap" in PostgREST.
  const { data: coupon } = await supabaseAdmin
    .from("coupons")
    .select("id, max_uses, times_used")
    .eq("code", code)
    .maybeSingle();
  if (!coupon) return false;

  if (coupon.max_uses == null) {
    await supabaseAdmin
      .from("coupons")
      .update({ times_used: coupon.times_used + 1 })
      .eq("id", coupon.id);
    return true;
  }

  // Capped increment: only land it if we're still under max_uses. The
  // `.lt("times_used", max_uses)` filter is the race winner here — if
  // another transaction got there first, our update affects 0 rows.
  const { data: updated, error } = await supabaseAdmin
    .from("coupons")
    .update({ times_used: coupon.times_used + 1 })
    .eq("id", coupon.id)
    .lt("times_used", coupon.max_uses)
    .select("id");
  if (error) {
    console.error("[coupon] increment error:", error);
    return false;
  }
  return (updated?.length ?? 0) > 0;
}
