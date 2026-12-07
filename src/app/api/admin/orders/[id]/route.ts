import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import {
  createTask,
  isLionWheelConfigured,
  LionWheelError,
} from "@/lib/lionwheel";
import type { ShippingAddress, PickupAddress } from "@/lib/types";

function isPickup(addr: ShippingAddress | PickupAddress): addr is PickupAddress {
  return (addr as PickupAddress).delivery_method === "pickup";
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  const body = await req.json();

  // Guard: you can't advance fulfillment on an order that wasn't paid for.
  if (body.fulfillment_status) {
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from("orders")
      .select(
        "payment_status, fulfillment_status, customer_name, customer_phone, customer_email, shipping_address, notes, tracking_number"
      )
      .eq("id", id)
      .single();
    if (fetchErr || !existing) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    if (existing.payment_status !== "paid") {
      return NextResponse.json(
        { error: "לא ניתן לעדכן סטטוס משלוח להזמנה שלא שולמה" },
        { status: 409 }
      );
    }

    // packing → shipped: create the LionWheel task BEFORE updating status.
    // If LionWheel fails we keep the order in `packing` so admin can retry
    // — avoids the bad state where status says "shipped" but no shipment
    // actually exists. Pickup orders skip the API call entirely (no street
    // address, coordinated via WhatsApp).
    if (
      existing.fulfillment_status === "packing" &&
      body.fulfillment_status === "shipped"
    ) {
      const addr = existing.shipping_address as ShippingAddress | PickupAddress;
      const alreadyHasTracking = !!existing.tracking_number;
      if (!isPickup(addr) && isLionWheelConfigured() && !alreadyHasTracking) {
        // Pickup (source) address comes from admin's settings page —
        // see /admin/settings → "כתובת איסוף למשלוחים". Env vars are a
        // fallback handled inside createTask itself.
        const { data: settings } = await supabaseAdmin
          .from("site_settings")
          .select(
            "pickup_name, pickup_phone, pickup_email, pickup_city, pickup_street, pickup_number, pickup_apartment, pickup_floor, pickup_zip, pickup_notes"
          )
          .eq("id", 1)
          .maybeSingle();
        try {
          const task = await createTask({
            originalOrderId: id,
            source: settings
              ? {
                  recipientName: settings.pickup_name ?? undefined,
                  phone: settings.pickup_phone ?? undefined,
                  email: settings.pickup_email ?? undefined,
                  city: settings.pickup_city ?? undefined,
                  street: settings.pickup_street ?? undefined,
                  number: settings.pickup_number ?? undefined,
                  apartment: settings.pickup_apartment ?? undefined,
                  floor: settings.pickup_floor ?? undefined,
                  zipCode: settings.pickup_zip ?? undefined,
                  notes: settings.pickup_notes ?? undefined,
                }
              : undefined,
            destination: {
              city: addr.city,
              street: addr.street,
              number: addr.house_number,
              apartment: addr.apartment,
              zipCode: addr.postal_code,
              recipientName: existing.customer_name,
              phone: existing.customer_phone,
              email: existing.customer_email ?? undefined,
              notes: existing.notes ?? undefined,
            },
          });
          body.tracking_number = task.tracking_link;
          body.courier = "LionWheel";
        } catch (e) {
          console.error("[orders.PATCH] LionWheel createTask failed:", e);
          const isDuplicate =
            e instanceof LionWheelError && e.info.kind === "duplicate";
          return NextResponse.json(
            {
              error: isDuplicate
                ? "כבר קיים משלוח ב-LionWheel עבור הזמנה זו. בטל את המשלוח הקיים או הזן מספר מעקב ידנית מתחת לכפתור."
                : "יצירת משלוח ב-LionWheel נכשלה. ההזמנה לא עודכנה — נסה שוב או הזן מספר מעקב ידנית.",
              detail: e instanceof Error ? e.message : String(e),
              kind: isDuplicate ? "lionwheel_duplicate" : "lionwheel_error",
            },
            { status: 502 }
          );
        }
      }

      body.shipped_at = new Date().toISOString();
    }
  }

  const { error } = await supabaseAdmin
    .from("orders")
    .update(body)
    .eq("id", id);

  if (error) {
    console.error("Order update error:", error);
    return NextResponse.json(
      { error: "שגיאה בעדכון הזמנה" },
      { status: 500 }
    );
  }

  // If marking as sold, update product statuses
  if (body.fulfillment_status === "delivered" || body.payment_status === "paid") {
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("items")
      .eq("id", id)
      .single();

    if (order?.items?.length) {
      await supabaseAdmin
        .from("products")
        .update({ status: "sold", sold_at: new Date().toISOString() })
        .in("id", order.items);
    }
  }

  return NextResponse.json({ ok: true });
}
