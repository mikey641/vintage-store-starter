import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { beginRedirect, isSumitConfigured } from "@/lib/sumit";
import { rateLimitOrDeny } from "@/lib/rateLimit";
import { validateCoupon } from "@/lib/coupon";
import {
  SHIPPING_COST,
  normalizePhone,
  isValidIsraeliMobile,
} from "@/lib/utils";

/**
 * POST /api/checkout
 *
 * Called from the checkout page when the customer is ready to pay.
 * Flow:
 *   1. Verify all items are still "available"
 *   2. Reserve them (status = reserved)
 *   3. Insert a pending order row
 *   4. Ask Sumit to create a hosted redirect payment page
 *   5. Return { paymentUrl } for the client to redirect to
 *
 * Store is an עוסק פטור (VAT-exempt) — prices are flat, no VAT component.
 * Sumit's Items use shekels with VATIncluded=false accordingly.
 */
export async function POST(req: NextRequest) {
  // Per-IP checkout throttle. Each successful checkout reserves products
  // and hits Sumit's API, so abusive volume is expensive for us in both
  // inventory holds and outbound API quota. A real customer almost never
  // exceeds 2-3 attempts in an hour (Sumit failure + retry + maybe a
  // second item). 5/hour is still painless for humans but makes a
  // scripted inventory-lock attack from a single IP unproductive.
  const limited = rateLimitOrDeny(req, {
    bucket: "checkout",
    limit: 5,
    windowMs: 60 * 60 * 1000,
  });
  if (limited) return limited;

  try {
    const body = await req.json();
    const {
      customer_name,
      customer_phone,
      customer_email,
      street,
      house_number,
      apartment,
      city,
      postal_code,
      billing_street,
      billing_city,
      billing_postal_code,
      delivery_method,
      items, // string[] — product ids
      coupon_code,
    } = body as {
      customer_name?: string;
      customer_phone?: string;
      customer_email?: string;
      street?: string;
      house_number?: string;
      apartment?: string;
      city?: string;
      postal_code?: string;
      billing_street?: string;
      billing_city?: string;
      billing_postal_code?: string;
      delivery_method?: "ship" | "pickup";
      items?: string[];
      coupon_code?: string;
    };

    const isPickup = delivery_method === "pickup";

    // Shipping address is only required when the order actually ships.
    // On pickup the customer provides a billing address instead; that's
    // validated lower down after we know we need it.
    if (
      !customer_name ||
      !customer_phone ||
      !items ||
      items.length === 0 ||
      (!isPickup && (!street || !house_number || !city))
    ) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    // Pickup orders must supply a billing address — that's the address
    // printed on the receipt, and without it we have nothing to put on
    // the invoice at all.
    if (isPickup && (!billing_street || !billing_city)) {
      return NextResponse.json(
        { error: "יש למלא כתובת לחיוב עבור הזמנות באיסוף עצמי" },
        { status: 400 }
      );
    }

    // Normalize + validate the phone server-side. Client validation is a UX
    // nicety; the DB should only ever see a canonical 10-digit Israeli mobile.
    const normalizedPhone = normalizePhone(customer_phone);
    if (!isValidIsraeliMobile(normalizedPhone)) {
      return NextResponse.json(
        { error: "מספר טלפון לא תקין — יש להזין מספר נייד ישראלי" },
        { status: 400 }
      );
    }

    // Release the customer's own stale `pending` orders that overlap with
    // the items they're trying to buy now. Without this, a customer who
    // bounces off Sumit (abandoned tab, failed card, etc.) is locked out
    // of retrying their own cart for the full 15-minute TTL — they'd see
    // "already reserved" on an item they just tried to buy themselves.
    // We match by phone number (customer_phone is required + normalized
    // above). Any item reservation held by those old orders is released
    // here; the atomic reserve block below then claims them fresh.
    const { data: stalePendingOrders } = await supabaseAdmin
      .from("orders")
      .select("id, items")
      .eq("customer_phone", normalizedPhone)
      .eq("payment_status", "pending");
    const overlappingOrderIds = (stalePendingOrders ?? [])
      .filter((o: { items: string[] }) =>
        o.items?.some((id: string) => items.includes(id))
      )
      .map((o: { id: string }) => o.id);
    if (overlappingOrderIds.length > 0) {
      const productsToRelease = (stalePendingOrders ?? [])
        .filter((o) => overlappingOrderIds.includes(o.id))
        .flatMap((o) => o.items ?? []);
      await supabaseAdmin
        .from("orders")
        .update({ payment_status: "failed" })
        .in("id", overlappingOrderIds);
      if (productsToRelease.length > 0) {
        await supabaseAdmin
          .from("products")
          .update({ status: "available", reserved_until: null })
          .in("id", productsToRelease);
      }
    }

    // Load products + confirm they're still buyable. A product counts as
    // "effectively available" if:
    //   - status = 'available', OR
    //   - status = 'reserved' but reserved_until < now() (stale lock the
    //     cron job is about to clean up — we may as well reclaim it inline)
    const { data: products, error: productsError } = await supabaseAdmin
      .from("products")
      .select("id, title_he, price, status, reserved_until")
      .in("id", items);
    if (productsError) throw productsError;

    const nowMs = Date.now();
    const isEffectivelyAvailable = (p: {
      status: string;
      reserved_until: string | null;
    }) =>
      p.status === "available" ||
      (p.status === "reserved" &&
        !!p.reserved_until &&
        new Date(p.reserved_until).getTime() < nowMs);

    if (!products || products.length !== items.length) {
      return NextResponse.json(
        { error: "חלק מהפריטים לא נמצאו" },
        { status: 404 }
      );
    }

    const blocked = products.find((p) => !isEffectivelyAvailable(p));
    if (blocked) {
      const msg =
        blocked.status === "sold"
          ? `הפריט "${blocked.title_he}" כבר נמכר`
          : `הפריט "${blocked.title_he}" שמור כעת עבור הזמנה אחרת — נסו שוב בעוד מספר דקות`;
      return NextResponse.json({ error: msg }, { status: 409 });
    }

    const subtotal = products.reduce((s, p) => s + p.price, 0);
    // Pickup orders waive the shipping fee. Keep a single `effectiveShipping`
    // so downstream code (order row, Sumit line items, display) stays in
    // sync regardless of delivery method.
    const effectiveShipping = isPickup ? 0 : SHIPPING_COST;

    // Re-validate the coupon server-side, never trust the client's
    // discount_amount. The validate endpoint the client used is purely
    // cosmetic; this is the source of truth for what we charge. We pass
    // the effective shipping so free_shipping coupons resolve correctly
    // (and are rejected on pickup orders where shipping is already 0).
    let appliedCouponCode: string | null = null;
    let discountAmount = 0;
    let discountIsShipping = false;
    if (coupon_code && typeof coupon_code === "string") {
      const result = await validateCoupon(
        coupon_code,
        subtotal,
        effectiveShipping
      );
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }
      appliedCouponCode = result.coupon.code;
      discountAmount = result.discount_amount;
      discountIsShipping = result.coupon.discount_type === "free_shipping";
    }

    const total = subtotal - discountAmount + effectiveShipping;

    const sumitConfigured = isSumitConfigured();

    // Reservation window. In prod (Sumit wired up) the customer has 15
    // minutes to finish paying before `release_expired_reservations` flips
    // the products back to `available`. In dev fallback we use a short 1-
    // minute TTL so race tests still exercise the 409 path but solo re-
    // testing isn't painful — the cron job runs every minute.
    const RESERVATION_MINUTES = sumitConfigured ? 15 : 1;
    const reservedUntilIso = new Date(
      nowMs + RESERVATION_MINUTES * 60 * 1000
    ).toISOString();
    const nowIso = new Date(nowMs).toISOString();

    // Atomic reserve: set status=reserved + reserved_until only for rows
    // that are currently either `available` or an expired reservation.
    // Anything held by a still-valid reservation is silently skipped and
    // caught by the count mismatch below (which rolls back our partial
    // work). This runs in both dev and prod so multi-device race tests
    // actually hit contention — dev-fallback orders are created as
    // `failed`, so the cron job will release the holds on schedule.
    const { data: reserved, error: reserveErr } = await supabaseAdmin
      .from("products")
      .update({ status: "reserved", reserved_until: reservedUntilIso })
      .in("id", items)
      .or(
        `status.eq.available,and(status.eq.reserved,reserved_until.lt.${nowIso})`
      )
      .select("id");
    if (reserveErr) throw reserveErr;

    if (!reserved || reserved.length !== items.length) {
      // Someone raced us for one of the items — roll back our own holds
      // and tell the customer.
      if (reserved && reserved.length > 0) {
        await supabaseAdmin
          .from("products")
          .update({ status: "available", reserved_until: null })
          .in(
            "id",
            reserved.map((r) => r.id)
          );
      }
      return NextResponse.json(
        { error: "חלק מהפריטים שמורים כרגע עבור לקוח אחר — נסו שוב בעוד מספר דקות" },
        { status: 409 }
      );
    }

    // Create the order. In dev fallback there's no real payment path, so
    // the order is born `failed` — an honest record of "customer tried to
    // pay but Sumit wasn't wired up". When Sumit is configured this stays
    // `pending` and the return handler / IPN flips it to `paid`.
    // Billing address: only persist when the customer actually entered one.
    // Any of street/city filled → treat it as a separate billing address;
    // otherwise null means "same as shipping" and display code should fall
    // back to `shipping_address`.
    const hasSeparateBilling = !!(billing_street || billing_city);
    const billingAddress = hasSeparateBilling
      ? {
          street: billing_street ?? "",
          city: billing_city ?? "",
          postal_code: billing_postal_code ?? "",
        }
      : null;

    const { data: order, error: orderError } = await supabaseAdmin
      .from("orders")
      .insert({
        customer_name,
        customer_phone: normalizedPhone,
        customer_email: customer_email || null,
        // On pickup the shipping_address holds the PUDO location details
        // instead of a street address. For ship orders, address is split
        // into street/house_number/apartment to match the Israel Post API.
        shipping_address: isPickup
          ? { delivery_method: "pickup" as const }
          : {
              street,
              house_number: house_number ?? "",
              city,
              postal_code,
              ...(apartment?.trim() ? { apartment: apartment.trim() } : {}),
            },
        billing_address: billingAddress,
        items,
        subtotal,
        shipping_cost: effectiveShipping,
        total,
        coupon_code: appliedCouponCode,
        discount_amount: discountAmount,
        payment_status: sumitConfigured ? "pending" : "failed",
      })
      .select()
      .single();
    if (orderError) throw orderError;

    // Build the Sumit item list (product line items + shipping + optional
    // discount). Sumit uses decimal shekels so we convert from our agorot
    // totals. Pickup orders skip the shipping line entirely. A discount is
    // sent as a negative-priced line so the Sumit receipt shows the same
    // breakdown the customer saw at checkout, and the Sumit-side total
    // matches our `order.total` exactly (verifyAndSettle compares them).
    const sumitItems: Array<{
      Item: { Name: string };
      Quantity: number;
      UnitPrice: number;
      Currency: "ILS";
    }> = products.map((p) => ({
      Item: { Name: p.title_he },
      Quantity: 1,
      UnitPrice: p.price / 100,
      Currency: "ILS",
    }));
    if (discountAmount > 0 && appliedCouponCode) {
      const label = discountIsShipping
        ? `משלוח חינם (${appliedCouponCode})`
        : `הנחה (${appliedCouponCode})`;
      sumitItems.push({
        Item: { Name: label },
        Quantity: 1,
        UnitPrice: -discountAmount / 100,
        Currency: "ILS",
      });
    }
    if (!isPickup) {
      sumitItems.push({
        Item: { Name: "משלוח" },
        Quantity: 1,
        UnitPrice: SHIPPING_COST / 100,
        Currency: "ILS",
      });
    }

    // Dev fallback: if Sumit credentials aren't configured yet, skip the
    // payment call and redirect to the order page with ?failed=1 so the
    // customer sees an honest "payment failed" screen. The order row was
    // already inserted as `failed`.
    //
    // We return a *relative* URL here on purpose: the client does
    // `window.location.href = paymentUrl`, which resolves against whatever
    // origin the browser is currently on.
    if (!sumitConfigured) {
      return NextResponse.json(
        {
          paymentUrl: `/order/${order.id}?failed=1`,
          orderId: order.id,
          sumitConfigured: false,
        },
        { status: 201 }
      );
    }

    // Sumit path: absolute URLs required. Sumit redirects the customer's
    // browser back to RedirectURL + OG-PaymentID, and can POST to IPNURL
    // server-to-server for resilience if the customer closes the tab.
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
    if (!siteUrl) {
      return NextResponse.json(
        {
          error:
            "NEXT_PUBLIC_SITE_URL is not set — required for Sumit payment redirects",
        },
        { status: 500 }
      );
    }
    if (/localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\./.test(siteUrl)) {
      console.warn(
        `[checkout] NEXT_PUBLIC_SITE_URL is "${siteUrl}". Sumit's servers cannot reach private/LAN addresses — use a public tunnel (ngrok, cloudflared) or deploy to staging before testing real payments.`
      );
    }
    const origin = siteUrl;

    let paymentUrl: string;
    try {
      // Address on the Sumit invoice should match the billing address the
      // customer just entered. Priority: explicit billing_* fields (filled
      // when the customer picked "separate billing" on ship, or on every
      // pickup order), else the shipping address.
      const useBillingOverride = !!(billing_street || billing_city);
      const sumitAddress = useBillingOverride
        ? billing_street
        : [street, house_number].filter(Boolean).join(" ");
      const sumitCity = useBillingOverride ? billing_city : city;
      const sumitZip = useBillingOverride ? billing_postal_code : postal_code;

      const res = await beginRedirect({
        customer: {
          Name: customer_name,
          Phone: normalizedPhone,
          EmailAddress: customer_email || undefined,
          Address: sumitAddress || undefined,
          City: sumitCity || undefined,
          ZipCode: sumitZip || undefined,
        },
        items: sumitItems,
        documentDescription: `Vintage Store — הזמנה #${order.order_number}`,
        externalIdentifier: order.id,
        redirectUrl: `${origin}/api/payments/sumit/return?orderId=${order.id}`,
        // Route cancel through the return handler (no OG-PaymentID → the
        // "customer bounced without paying" branch), so the order is
        // marked failed and the reservation is released instead of
        // leaving the row stuck at pending for 15 min.
        cancelRedirectUrl: `${origin}/api/payments/sumit/return?orderId=${order.id}`,
        ipnUrl: `${origin}/api/webhooks/sumit?orderId=${order.id}`,
        sendUpdateByEmailAddress: customer_email || undefined,
      });
      paymentUrl = res.RedirectURL;
    } catch (sumitErr) {
      // Sumit rejected the request or was unreachable. The reservation
      // we just took would otherwise block this customer (and anyone
      // else) from retrying for 15 minutes — release it immediately and
      // flip the order to `failed` so state is honest.
      console.error("[checkout] Sumit beginredirect failed:", sumitErr);
      await supabaseAdmin
        .from("products")
        .update({ status: "available", reserved_until: null })
        .in("id", items);
      await supabaseAdmin
        .from("orders")
        .update({ payment_status: "failed" })
        .eq("id", order.id);
      throw sumitErr;
    }

    return NextResponse.json(
      { paymentUrl, orderId: order.id },
      { status: 201 }
    );
  } catch (err) {
    // Log the full error server-side but never surface its `.message` to
    // the customer — Supabase errors include SQL constraint names and
    // table hints, Sumit errors echo internal API details. Either would
    // help an attacker probe the schema. The customer just needs a
    // generic Hebrew string so the UI can display it.
    console.error("Checkout error:", err);
    return NextResponse.json(
      { error: "שגיאה ביצירת תשלום — נסו שוב בעוד מספר רגעים" },
      { status: 500 }
    );
  }
}
