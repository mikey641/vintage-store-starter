import "server-only";
import { Resend } from "resend";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { formatPrice } from "@/lib/utils";
import type { Order, Product, ShippingAddress, PickupAddress } from "@/lib/types";

/**
 * Customer-facing order-confirmation email — sent once when an order
 * flips to `payment_status = 'paid'`. Complements Sumit's auto-mailed
 * payment receipt: Sumit's email is the bookkeeping document; ours has
 * the order number, the items the customer bought, the shipping address,
 * and the "what happens next" copy that Sumit can't know about.
 *
 * Transactional — no unsubscribe footer, no marketing list checks.
 * Provider is Resend (same as newsletterMail.ts). Skipped silently if
 * RESEND_API_KEY isn't set so local dev works without outbound mail.
 */

const FROM_FALLBACK = "Vintage Store <onboarding@resend.dev>";

function siteBase(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
}

function isPickup(addr: ShippingAddress | PickupAddress): addr is PickupAddress {
  return (addr as PickupAddress).delivery_method === "pickup";
}

function shippingAddressLine(addr: ShippingAddress | PickupAddress): string {
  if (isPickup(addr)) return "איסוף עצמי בתיאום (פתח תקווה)";
  const parts = [
    addr.street,
    addr.house_number,
    addr.apartment ? `דירה ${addr.apartment}` : null,
    addr.city,
    addr.postal_code,
  ].filter(Boolean);
  return parts.join(", ");
}

function renderHtml(order: Order, items: Product[]): string {
  const orderUrl = `${siteBase()}/order/${order.id}`;
  const addr = shippingAddressLine(
    order.shipping_address as ShippingAddress | PickupAddress
  );
  const isPickupOrder = isPickup(
    order.shipping_address as ShippingAddress | PickupAddress
  );
  const discount = order.discount_amount ?? 0;

  const itemRows = items
    .map(
      (p) => `
      <tr>
        <td style="padding:8px 0;font-size:14px;color:#000000;">${escapeHtml(p.title_he)}</td>
        <td style="padding:8px 0;font-size:14px;color:#000000;text-align:left;white-space:nowrap;" dir="ltr">${formatPriceText(p.price)}</td>
      </tr>`
    )
    .join("");

  const discountRow = discount
    ? `<tr>
         <td style="padding:6px 0;font-size:14px;color:#5A6B4A;">הנחה${order.coupon_code ? ` (${escapeHtml(order.coupon_code)})` : ""}</td>
         <td style="padding:6px 0;font-size:14px;color:#5A6B4A;text-align:left;white-space:nowrap;" dir="ltr">−${formatPriceText(discount)}</td>
       </tr>`
    : "";

  const shippingRow = isPickupOrder
    ? `<tr>
         <td style="padding:6px 0;font-size:14px;color:#666666;">איסוף עצמי</td>
         <td style="padding:6px 0;font-size:14px;color:#666666;text-align:left;white-space:nowrap;">חינם</td>
       </tr>`
    : `<tr>
         <td style="padding:6px 0;font-size:14px;color:#666666;">משלוח</td>
         <td style="padding:6px 0;font-size:14px;color:#666666;text-align:left;white-space:nowrap;" dir="ltr">${formatPriceText(order.shipping_cost)}</td>
       </tr>`;

  const nextStepsCopy = isPickupOrder
    ? "ניצור איתך קשר בקרוב בוואטסאפ לתיאום מועד לאיסוף."
    : "המשלוח יצא בימים הקרובים. כשהחבילה תהיה בדרך, נשלח לך מספר מעקב.";

  return `<!doctype html>
<html dir="rtl" lang="he">
  <body style="margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;color:#000000;">
    <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #ECECEC;border-radius:12px;padding:32px;">
      <h1 style="font-size:22px;margin:0 0 8px;">תודה על ההזמנה!</h1>
      <p style="font-size:14px;line-height:1.6;margin:0 0 24px;color:#333333;">
        קיבלנו את ההזמנה שלך. הנה הפרטים:
      </p>

      <p style="font-size:13px;margin:0 0 16px;color:#666666;">
        מספר הזמנה:
        <span style="color:#000000;font-weight:600;" dir="ltr">#${order.order_number}</span>
      </p>

      <h2 style="font-size:14px;margin:24px 0 8px;color:#6B6B6B;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">פריטים</h2>
      <table style="width:100%;border-collapse:collapse;">
        ${itemRows}
      </table>

      <div style="border-top:1px solid #ECECEC;margin-top:16px;padding-top:12px;">
        <table style="width:100%;border-collapse:collapse;">
          <tr>
            <td style="padding:6px 0;font-size:14px;color:#666666;">סכום ביניים</td>
            <td style="padding:6px 0;font-size:14px;color:#666666;text-align:left;white-space:nowrap;" dir="ltr">${formatPriceText(order.subtotal)}</td>
          </tr>
          ${discountRow}
          ${shippingRow}
          <tr>
            <td style="padding:10px 0 0;font-size:15px;color:#000000;font-weight:700;border-top:1px solid #ECECEC;">סך הכל</td>
            <td style="padding:10px 0 0;font-size:15px;color:#000000;font-weight:700;text-align:left;white-space:nowrap;border-top:1px solid #ECECEC;" dir="ltr">${formatPriceText(order.total)}</td>
          </tr>
        </table>
      </div>

      <h2 style="font-size:14px;margin:24px 0 8px;color:#6B6B6B;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">${isPickupOrder ? "נקודת איסוף" : "כתובת משלוח"}</h2>
      <p style="font-size:14px;line-height:1.6;margin:0 0 4px;color:#000000;">
        ${escapeHtml(order.customer_name)}
      </p>
      <p style="font-size:14px;line-height:1.6;margin:0;color:#333333;">
        ${escapeHtml(addr)}
      </p>

      <p style="font-size:14px;line-height:1.6;margin:24px 0 0;color:#333333;">
        ${nextStepsCopy}
      </p>

      ${
        siteBase()
          ? `<p style="margin:24px 0 0;">
               <a href="${orderUrl}" style="display:inline-block;padding:12px 24px;background:#000000;color:#FFFFFF;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">צפייה בהזמנה</a>
             </p>`
          : ""
      }

      <p style="font-size:12px;line-height:1.6;margin:32px 0 0;color:#6B6B6B;">
        יש שאלה? אפשר להשיב למייל הזה או לכתוב לנו בוואטסאפ: 050-000-0000.
      </p>
    </div>
  </body>
</html>`;
}

function renderText(order: Order, items: Product[]): string {
  const addr = shippingAddressLine(
    order.shipping_address as ShippingAddress | PickupAddress
  );
  const isPickupOrder = isPickup(
    order.shipping_address as ShippingAddress | PickupAddress
  );
  const lines: string[] = [
    "תודה על ההזמנה!",
    "",
    `מספר הזמנה: #${order.order_number}`,
    "",
    "פריטים:",
    ...items.map((p) => `  · ${p.title_he} — ${formatPrice(p.price)}`),
    "",
    `סכום ביניים: ${formatPrice(order.subtotal)}`,
  ];
  if (order.discount_amount && order.discount_amount > 0) {
    lines.push(
      `הנחה${order.coupon_code ? ` (${order.coupon_code})` : ""}: −${formatPrice(order.discount_amount)}`
    );
  }
  if (isPickupOrder) {
    lines.push("איסוף עצמי: חינם");
  } else {
    lines.push(`משלוח: ${formatPrice(order.shipping_cost)}`);
  }
  lines.push(
    `סך הכל: ${formatPrice(order.total)}`,
    "",
    isPickupOrder ? "נקודת איסוף:" : "כתובת משלוח:",
    `  ${order.customer_name}`,
    `  ${addr}`,
    "",
    isPickupOrder
      ? "ניצור איתך קשר בקרוב בוואטסאפ לתיאום מועד לאיסוף."
      : "המשלוח יצא בימים הקרובים. כשהחבילה תהיה בדרך, נשלח לך מספר מעקב.",
    "",
    "יש שאלה? אפשר להשיב למייל הזה או לכתוב לנו בוואטסאפ: 050-000-0000."
  );
  return lines.join("\n");
}

// formatPrice from utils returns JSX in the checkout client. For email
// we need a plain string with the symbol and decimal, in LTR order.
function formatPriceText(agorot: number): string {
  return `₪${(agorot / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Fetch order + product details and email the customer their confirmation.
 * Returns silently on success or any non-fatal failure — the caller treats
 * confirmation mail as best-effort. We never block payment settlement on
 * email delivery.
 */
export async function sendOrderConfirmation(orderId: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;

  const { data: order, error } = await supabaseAdmin
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .single<Order>();
  if (error || !order) {
    console.error(
      `[orderMail] could not load order ${orderId} for confirmation:`,
      error
    );
    return;
  }
  if (!order.customer_email) {
    // No email on file — nothing to send. Phone-only orders are valid;
    // confirmation in those cases comes via the WhatsApp follow-up.
    return;
  }

  const { data: products } = await supabaseAdmin
    .from("products")
    .select("id, title_he, price")
    .in("id", order.items ?? []);
  const items = (products ?? []) as Product[];

  if (!apiKey) {
    console.warn(
      `[orderMail] RESEND_API_KEY not set — would have emailed ${order.customer_email} for order #${order.order_number}`
    );
    return;
  }

  const resend = new Resend(apiKey);
  // Order confirmations get their own sender so they don't go out as
  // "newsletter@…". Priority: RESEND_ORDER_FROM → RESEND_FROM → fallback.
  const from =
    process.env.RESEND_ORDER_FROM ??
    process.env.RESEND_FROM ??
    FROM_FALLBACK;

  try {
    const { error: sendErr } = await resend.emails.send({
      from,
      to: order.customer_email,
      subject: `אישור הזמנה #${order.order_number} - Vintage Store`,
      html: renderHtml(order, items),
      text: renderText(order, items),
      // The Sumit receipt comes from c+<paymentId>@sumit.co.il — reply-to
      // here points back to the shop so customer questions land with us.
      replyTo: "hello@example.com",
    });
    if (sendErr) {
      console.error(
        `[orderMail] Resend send failed for order ${order.id}:`,
        sendErr
      );
    }
  } catch (e) {
    console.error(`[orderMail] unexpected send failure for order ${order.id}:`, e);
  }
}
