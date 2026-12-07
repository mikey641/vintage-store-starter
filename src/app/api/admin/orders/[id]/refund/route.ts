import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { refundCardPayment, isSumitConfigured } from "@/lib/sumit";
import {
  createReturnTask,
  isLionWheelConfigured,
  LionWheelError,
} from "@/lib/lionwheel";
import type {
  Order,
  Product,
  RefundMode,
  ShippingAddress,
  PickupAddress,
} from "@/lib/types";

function isPickupAddr(
  addr: ShippingAddress | PickupAddress
): addr is PickupAddress {
  return (addr as PickupAddress).delivery_method === "pickup";
}

interface RefundBody {
  mode: RefundMode;
  reason?: string;
  /** For `mode = 'items'`: product ids to refund. */
  item_ids?: string[];
  /** Subset of `item_ids` that were physically returned and should go
   *  back on the shelf. The rest are credited but stay sold. */
  return_to_stock?: string[];
  /** For `mode = 'items'`: include shipping in the refund total. */
  refund_shipping?: boolean;
  /** For `mode = 'amount'`: free-form agorot to refund. */
  amount?: number;
  /** When false, skip the actual Sumit call (admin will issue the credit
   *  manually in the Sumit dashboard). The refund row is still recorded
   *  so the order state stays accurate. */
  call_sumit?: boolean;
  /** When true, also book a LionWheel reverse shipment that collects the
   *  item(s) from the customer and brings them back to the store. Only
   *  meaningful for ship (non-pickup) orders. */
  create_return_shipment?: boolean;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  const body = (await req.json()) as RefundBody;

  // Load the order + its existing refunds + the products in the order
  // so we can compute totals and pick line-item names for the credit note.
  const { data: order, error: orderErr } = await supabaseAdmin
    .from("orders")
    .select("*")
    .eq("id", id)
    .single<Order>();
  if (orderErr || !order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  if (order.payment_status !== "paid") {
    return NextResponse.json(
      { error: "ניתן לזכות רק הזמנות ששולמו" },
      { status: 409 }
    );
  }

  const { data: priorRefunds } = await supabaseAdmin
    .from("order_refunds")
    .select("amount")
    .eq("order_id", id);
  const alreadyRefunded = (priorRefunds ?? []).reduce(
    (s, r) => s + (r.amount ?? 0),
    0
  );
  const remaining = order.total - alreadyRefunded;
  if (remaining <= 0) {
    return NextResponse.json(
      { error: "ההזמנה כבר זוכתה במלואה" },
      { status: 409 }
    );
  }

  // Load products so we can build accurate credit-note line items even
  // if a product has since been deleted (we keep the cached title in
  // the order's items[] just-in-case below).
  const { data: products } = await supabaseAdmin
    .from("products")
    .select("id, title_he, price")
    .in("id", order.items ?? []);
  const productsById = new Map<string, Pick<Product, "id" | "title_he" | "price">>();
  (products ?? []).forEach((p) =>
    productsById.set(p.id, p as Pick<Product, "id" | "title_he" | "price">)
  );

  // ──────── compute refund amount + line items ────────
  let amount = 0;
  let itemsRefunded: string[] = [];
  let returnToStock: string[] = [];
  let shippingRefunded = false;
  let lineItems: { name: string; quantity: number; unitPriceShekels: number }[] = [];

  if (body.mode === "full") {
    amount = remaining;
    itemsRefunded = order.items ?? [];
    returnToStock = body.return_to_stock ?? [];
    shippingRefunded = order.shipping_cost > 0;
    lineItems = (order.items ?? []).map((pid) => {
      const p = productsById.get(pid);
      return {
        name: p?.title_he ?? "פריט",
        quantity: 1,
        unitPriceShekels: (p?.price ?? 0) / 100,
      };
    });
    if (shippingRefunded) {
      lineItems.push({
        name: "משלוח",
        quantity: 1,
        unitPriceShekels: order.shipping_cost / 100,
      });
    }
  } else if (body.mode === "items") {
    const ids = (body.item_ids ?? []).filter((pid) =>
      (order.items ?? []).includes(pid)
    );
    if (ids.length === 0 && !body.refund_shipping) {
      return NextResponse.json(
        { error: "יש לבחור לפחות פריט אחד או לסמן זיכוי משלוח" },
        { status: 400 }
      );
    }
    itemsRefunded = ids;
    returnToStock = (body.return_to_stock ?? []).filter((pid) =>
      ids.includes(pid)
    );
    shippingRefunded = !!body.refund_shipping && order.shipping_cost > 0;
    for (const pid of ids) {
      const p = productsById.get(pid);
      const price = p?.price ?? 0;
      amount += price;
      lineItems.push({
        name: p?.title_he ?? "פריט",
        quantity: 1,
        unitPriceShekels: price / 100,
      });
    }
    if (shippingRefunded) {
      amount += order.shipping_cost;
      lineItems.push({
        name: "משלוח",
        quantity: 1,
        unitPriceShekels: order.shipping_cost / 100,
      });
    }
  } else if (body.mode === "amount") {
    if (
      typeof body.amount !== "number" ||
      !Number.isInteger(body.amount) ||
      body.amount <= 0
    ) {
      return NextResponse.json(
        { error: "סכום זיכוי לא תקין" },
        { status: 400 }
      );
    }
    amount = body.amount;
    lineItems = [
      {
        name: "החזר כספי",
        quantity: 1,
        unitPriceShekels: amount / 100,
      },
    ];
  } else {
    return NextResponse.json({ error: "מצב זיכוי לא תקין" }, { status: 400 });
  }

  if (amount > remaining) {
    return NextResponse.json(
      {
        error: `סכום הזיכוי (₪${(amount / 100).toFixed(2)}) גדול מהיתרה לזיכוי (₪${(remaining / 100).toFixed(2)})`,
      },
      { status: 400 }
    );
  }

  // ──────── card refund (Sumit CreditGuy gateway) ────────
  // The actual money-back-to-card. Done FIRST: if the card credit
  // fails we return an error and record nothing, so we never show a
  // refund that didn't actually move money. Skipped only when (a) the
  // caller opted out (`call_sumit: false`), (b) Sumit isn't configured,
  // or (c) there's no payment_reference (dev-fallback orders) — in
  // those cases the refund is recorded for bookkeeping but the admin
  // must move the money manually.
  let sumitTransactionId: string | null = null;
  const shouldRefundCard =
    body.call_sumit !== false &&
    isSumitConfigured() &&
    !!order.payment_reference;
  if (shouldRefundCard) {
    try {
      const result = await refundCardPayment({
        paymentId: order.payment_reference!,
        amountShekels: amount / 100,
      });
      sumitTransactionId = result.transactionId
        ? String(result.transactionId)
        : null;
    } catch (err) {
      console.error("[orders/refund] card refund failed:", err);
      return NextResponse.json(
        {
          error:
            "ההחזר לכרטיס נכשל. ההזמנה לא עודכנה — בדוק את הפרטים ונסה שוב.",
          detail: err instanceof Error ? err.message : String(err),
        },
        { status: 502 }
      );
    }
  }

  // ──────── return (reverse) shipment ────────
  // Books a LionWheel pickup from the customer back to the store. The
  // card refund already succeeded by here, so a failure to book the
  // label must NOT lose the refund record — we null the return fields,
  // attach a warning to the response, and let the refund persist.
  // Admin can book the pickup by hand.
  let returnTrackingLink: string | null = null;
  let returnPublicId: string | null = null;
  let returnWarning: string | null = null;
  const addr = order.shipping_address as ShippingAddress | PickupAddress;
  if (body.create_return_shipment) {
    if (isPickupAddr(addr)) {
      returnWarning =
        "הזמנת איסוף עצמי — לא נוצר משלוח החזרה (הלקוח מחזיר פיזית).";
    } else if (!isLionWheelConfigured()) {
      returnWarning = "LionWheel לא מוגדר — משלוח ההחזרה לא נוצר.";
    } else {
      const { data: settings } = await supabaseAdmin
        .from("site_settings")
        .select(
          "pickup_name, pickup_phone, pickup_email, pickup_city, pickup_street, pickup_number, pickup_apartment, pickup_floor, pickup_zip, pickup_notes"
        )
        .eq("id", 1)
        .maybeSingle();
      try {
        const task = await createReturnTask({
          // Distinct external id — the order UUID itself is already used
          // by the outbound shipment. Timestamp keeps repeat returns on
          // the same order unique too.
          returnExternalId: `${order.id}-return-${Date.now()}`,
          from: {
            recipientName: order.customer_name,
            phone: order.customer_phone,
            email: order.customer_email ?? undefined,
            city: addr.city,
            street: addr.street,
            number: addr.house_number,
            apartment: addr.apartment,
            zipCode: addr.postal_code,
          },
          to: {
            city: settings?.pickup_city ?? "",
            street: settings?.pickup_street ?? "",
            number: settings?.pickup_number ?? "",
            apartment: settings?.pickup_apartment ?? undefined,
            floor: settings?.pickup_floor ?? undefined,
            zipCode: settings?.pickup_zip ?? undefined,
            recipientName: settings?.pickup_name ?? "Vintage Store",
            phone: settings?.pickup_phone ?? "",
            email: settings?.pickup_email ?? undefined,
            notes: settings?.pickup_notes ?? undefined,
          },
          notes: `החזרה — הזמנה #${order.order_number}`,
        });
        returnTrackingLink = task.tracking_link;
        returnPublicId = task.public_id;
      } catch (err) {
        console.error("[orders/refund] createReturnTask failed:", err);
        returnWarning =
          err instanceof LionWheelError
            ? `יצירת משלוח החזרה נכשלה: ${err.message}`
            : "יצירת משלוח החזרה נכשלה — צור איסוף ידנית ב-LionWheel.";
      }
    }
  }

  // ──────── persist + side effects ────────
  const { data: refund, error: insertErr } = await supabaseAdmin
    .from("order_refunds")
    .insert({
      order_id: order.id,
      amount,
      mode: body.mode,
      reason: body.reason ?? null,
      items_refunded: itemsRefunded,
      items_returned_to_stock: returnToStock,
      shipping_refunded: shippingRefunded,
      sumit_transaction_id: sumitTransactionId,
      return_tracking_link: returnTrackingLink,
      return_public_id: returnPublicId,
    })
    .select()
    .single();
  if (insertErr) {
    console.error("[orders/refund] insert error:", insertErr);
    return NextResponse.json(
      { error: "שגיאה בשמירת הזיכוי" },
      { status: 500 }
    );
  }

  if (returnToStock.length > 0) {
    await supabaseAdmin
      .from("products")
      .update({ status: "available", sold_at: null, reserved_until: null })
      .in("id", returnToStock);
  }

  // Flip the order's payment_status if we've now refunded the full total.
  const newTotalRefunded = alreadyRefunded + amount;
  if (newTotalRefunded >= order.total) {
    await supabaseAdmin
      .from("orders")
      .update({ payment_status: "refunded" })
      .eq("id", order.id);
  }

  return NextResponse.json({
    ok: true,
    refund,
    card_refunded: shouldRefundCard,
    sumit_transaction_id: sumitTransactionId,
    return_tracking_link: returnTrackingLink,
    return_warning: returnWarning,
  });
}
