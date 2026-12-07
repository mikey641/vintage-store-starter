import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

/**
 * POST /api/cart/check
 *
 * Returns the real buy-ability state of each cart item. The cart page can't
 * read reserved rows via the anon client (RLS hides them), so it asks us.
 *
 * Request body:
 *   { items: string[], orderId?: string }
 *
 * `orderId` is an optional session-scoped ownership hint — if the customer
 * just hit checkout in this tab, we save the resulting order id to
 * sessionStorage and pass it here so that *their own* reservation doesn't
 * come back as "sold to another customer". We only honor the hint for
 * rows where the order actually contains the product id, so a malicious
 * client can't fake ownership of arbitrary items.
 *
 * Response:
 *   { states: { [productId]: "available" | "mine" | "unavailable" } }
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      items?: string[];
      orderId?: string;
    };
    const items = body.items ?? [];
    const orderId = body.orderId;

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ states: {} });
    }

    // Pull the real status/reserved_until — admin client bypasses RLS so
    // we see reserved rows that the anon cart query couldn't.
    const { data: products, error } = await supabaseAdmin
      .from("products")
      .select("id, status, reserved_until")
      .in("id", items);
    if (error) throw error;

    // Look up the session's own order (if provided) so we can tell whether
    // a reservation belongs to this customer. We check items @> the product
    // id at the per-product step below.
    let ownedItemIds: Set<string> = new Set();
    if (orderId) {
      const { data: order } = await supabaseAdmin
        .from("orders")
        .select("id, items, payment_status")
        .eq("id", orderId)
        .single<{ id: string; items: string[]; payment_status: string }>();
      // Only count unpaid orders — once payment landed the product is
      // `sold`, not reserved, and the cart-ownership concept is moot.
      if (
        order &&
        (order.payment_status === "pending" ||
          order.payment_status === "failed")
      ) {
        ownedItemIds = new Set(order.items);
      }
    }

    const nowMs = Date.now();
    const states: Record<string, "available" | "mine" | "unavailable"> = {};
    // Items that didn't come back from the DB at all are unavailable
    // (deleted/unknown). Default every requested id to unavailable, then
    // let the product-level check upgrade it.
    for (const id of items) states[id] = "unavailable";

    for (const p of products ?? []) {
      if (p.status === "available") {
        states[p.id] = "available";
        continue;
      }

      const stillReserved =
        p.status === "reserved" &&
        !!p.reserved_until &&
        new Date(p.reserved_until).getTime() > nowMs;

      if (stillReserved && ownedItemIds.has(p.id)) {
        states[p.id] = "mine";
      } else {
        states[p.id] = "unavailable";
      }
    }

    return NextResponse.json({ states });
  } catch (err) {
    // Never surface raw error messages — a Supabase error here would
    // leak schema/column names to any client that can POST to us.
    console.error("Cart check error:", err);
    return NextResponse.json({ error: "Cart check failed" }, { status: 500 });
  }
}
