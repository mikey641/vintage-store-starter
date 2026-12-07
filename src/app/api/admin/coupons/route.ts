import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { normalizeCode } from "@/lib/coupon";
import type { CouponDiscountType } from "@/lib/types";

/**
 * GET /api/admin/coupons — list all coupons, newest first.
 * POST /api/admin/coupons — create a new coupon.
 */

interface CouponInput {
  code?: string;
  discount_type?: CouponDiscountType;
  discount_value?: number;
  active?: boolean;
  expires_at?: string | null;
  max_uses?: number | null;
  min_subtotal?: number | null;
  notes?: string | null;
}

const VALID_TYPES: CouponDiscountType[] = [
  "percent",
  "fixed_amount",
  "free_shipping",
];

function validateInput(
  body: CouponInput,
  partial: boolean
): { error: string } | { ok: true } {
  if (!partial) {
    if (!body.code || typeof body.code !== "string") {
      return { error: "code is required" };
    }
    if (!body.discount_type || !VALID_TYPES.includes(body.discount_type)) {
      return {
        error: "discount_type must be 'percent', 'fixed_amount', or 'free_shipping'",
      };
    }
    // free_shipping doesn't carry a value — callers may omit it, and we
    // coerce it to 0 in the insert payload.
    if (body.discount_type !== "free_shipping") {
      if (
        typeof body.discount_value !== "number" ||
        !Number.isFinite(body.discount_value)
      ) {
        return { error: "discount_value must be a number" };
      }
    }
  }
  if (body.discount_type === "percent" && body.discount_value != null) {
    if (
      !Number.isInteger(body.discount_value) ||
      body.discount_value < 1 ||
      body.discount_value > 100
    ) {
      return { error: "percent discount_value must be an integer 1-100" };
    }
  }
  if (body.discount_type === "fixed_amount" && body.discount_value != null) {
    if (!Number.isInteger(body.discount_value) || body.discount_value <= 0) {
      return { error: "fixed_amount discount_value must be a positive integer (agorot)" };
    }
  }
  if (body.max_uses != null) {
    if (!Number.isInteger(body.max_uses) || body.max_uses <= 0) {
      return { error: "max_uses must be a positive integer or null" };
    }
  }
  if (body.min_subtotal != null) {
    if (!Number.isInteger(body.min_subtotal) || body.min_subtotal < 0) {
      return { error: "min_subtotal must be a non-negative integer (agorot) or null" };
    }
  }
  return { ok: true };
}

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const { data, error } = await supabaseAdmin
    .from("coupons")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[admin/coupons] list error:", error);
    return NextResponse.json({ error: "שגיאה בטעינת קופונים" }, { status: 500 });
  }

  return NextResponse.json({ coupons: data ?? [] });
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const body = (await req.json()) as CouponInput;
  const check = validateInput(body, false);
  if ("error" in check) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }

  const code = normalizeCode(body.code!);
  if (!code) {
    return NextResponse.json({ error: "code is required" }, { status: 400 });
  }

  // free_shipping has no value — DB enforces discount_value=0 for that type.
  const discount_value =
    body.discount_type === "free_shipping" ? 0 : body.discount_value!;

  const insertPayload = {
    code,
    discount_type: body.discount_type!,
    discount_value,
    active: body.active ?? true,
    expires_at: body.expires_at ?? null,
    max_uses: body.max_uses ?? null,
    min_subtotal: body.min_subtotal ?? null,
    notes: body.notes ?? null,
  };

  const { data, error } = await supabaseAdmin
    .from("coupons")
    .insert(insertPayload)
    .select()
    .single();

  if (error) {
    // 23505 = unique_violation — surface a friendly message instead of
    // the raw Postgres error.
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "קוד הנחה כבר קיים" },
        { status: 409 }
      );
    }
    console.error("[admin/coupons] insert error:", error);
    return NextResponse.json({ error: "שגיאה ביצירת קופון" }, { status: 500 });
  }

  return NextResponse.json({ coupon: data }, { status: 201 });
}
