import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { normalizeCode } from "@/lib/coupon";
import type { CouponDiscountType } from "@/lib/types";

interface CouponPatch {
  code?: string;
  discount_type?: CouponDiscountType;
  discount_value?: number;
  active?: boolean;
  expires_at?: string | null;
  max_uses?: number | null;
  min_subtotal?: number | null;
  notes?: string | null;
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  const body = (await req.json()) as CouponPatch;

  const patch: Record<string, unknown> = {};
  if (body.code !== undefined) patch.code = normalizeCode(body.code);
  if (body.discount_type !== undefined) patch.discount_type = body.discount_type;
  if (body.discount_value !== undefined) patch.discount_value = body.discount_value;
  if (body.active !== undefined) patch.active = body.active;
  if (body.expires_at !== undefined) patch.expires_at = body.expires_at;
  if (body.max_uses !== undefined) patch.max_uses = body.max_uses;
  if (body.min_subtotal !== undefined) patch.min_subtotal = body.min_subtotal;
  if (body.notes !== undefined) patch.notes = body.notes;

  // Flipping a coupon to free_shipping forces discount_value to 0 — the
  // DB check constraint requires it, so quietly reset rather than make
  // the admin send both fields.
  if (patch.discount_type === "free_shipping" && patch.discount_value === undefined) {
    patch.discount_value = 0;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from("coupons")
    .update(patch)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "קוד הנחה כבר קיים" },
        { status: 409 }
      );
    }
    if (error.code === "23514") {
      // check_violation — bad discount_value / max_uses / min_subtotal
      return NextResponse.json(
        { error: "ערכי הקופון לא תקינים" },
        { status: 400 }
      );
    }
    console.error("[admin/coupons:id] update error:", error);
    return NextResponse.json({ error: "שגיאה בעדכון קופון" }, { status: 500 });
  }

  return NextResponse.json({ coupon: data });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;

  const { error } = await supabaseAdmin.from("coupons").delete().eq("id", id);

  if (error) {
    console.error("[admin/coupons:id] delete error:", error);
    return NextResponse.json({ error: "שגיאה במחיקת קופון" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
