import Link from "next/link";
import Image from "next/image";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import OrderCartCleaner from "./OrderCartCleaner";
import OrderPurchaseTracker from "./OrderPurchaseTracker";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import type { Order } from "@/lib/types";

// Matches the checkout/cart price formatter — isolated inline-flex span
// that renders "₪ 180.00" in LTR regardless of surrounding RTL context.
const fmt = (agorot: number) => (
  <span
    className="inline-flex items-baseline gap-1 tabular-nums"
    style={{ unicodeBidi: "isolate", direction: "ltr" }}
  >
    <span>₪</span>
    <span>
      {(agorot / 100).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}
    </span>
  </span>
);

interface OrderConfirmProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string; failed?: string; conflict?: string }>;
}

export default async function OrderConfirmPage({
  params,
  searchParams,
}: OrderConfirmProps) {
  const { id } = await params;
  const { paid, failed, conflict } = await searchParams;

  // We look up via the admin client because the `orders` table has RLS that
  // denies public access. The URL is a UUID so guessing is infeasible.
  const { data: order } = await supabaseAdmin
    .from("orders")
    .select("*")
    .eq("id", id)
    .single<Order>();

  if (!order) {
    return (
      <>
        <Header />
        <main className="flex-1 flex items-center justify-center">
          <p>הזמנה לא נמצאה</p>
        </main>
        <Footer />
      </>
    );
  }

  // Fetch product details for the order's items
  let products: {
    id: string;
    title_he: string;
    price: number;
    images: string[];
    status: string;
    reserved_until: string | null;
  }[] = [];
  if (order.items?.length) {
    const { data } = await supabaseAdmin
      .from("products")
      .select("id, title_he, price, images, status, reserved_until")
      .in("id", order.items);
    products = data ?? [];
  }

  // Figure out which UI state to render.
  // - paid: return handler / IPN settled + order.payment_status === 'paid'
  // - conflict: money charged but items sold to someone else — needs refund
  // - processing: success redirect (?paid=1) but settlement hasn't fired yet
  // - failed: ?failed=1 from Sumit, or order.payment_status === 'failed'
  // - pending: default / older orders
  const isConflict =
    conflict === "1" || order.payment_status === "needs_refund";
  const isFailed =
    !isConflict && (failed === "1" || order.payment_status === "failed");
  const isPaid = !isConflict && order.payment_status === "paid";
  const isProcessing = !isPaid && !isFailed && !isConflict && paid === "1";

  // If payment failed, tell the customer how long we're still holding their
  // items. We look at the earliest expiring reservation among items that are
  // still `reserved` for this order — if any item is no longer reserved
  // (released or grabbed), we don't over-promise.
  let reservedMinutesLeft: number | null = null;
  if (isFailed && products.length > 0) {
    const now = Date.now();
    const expiries = products
      .filter((p) => p.status === "reserved" && p.reserved_until)
      .map((p) => new Date(p.reserved_until!).getTime())
      .filter((t) => t > now);
    if (expiries.length === products.length && expiries.length > 0) {
      const earliest = Math.min(...expiries);
      reservedMinutesLeft = Math.max(1, Math.ceil((earliest - now) / 60000));
    }
  }

  // Pickup orders stash { delivery_method: "pickup" } in shipping_address
  // instead of a real address. Detect that so we can render the right
  // copy and fall back to billing_address for the receipt.
  const shipping = order.shipping_address as
    | {
        street?: string;
        house_number?: string;
        apartment?: string;
        city?: string;
        postal_code?: string;
        address_extra?: string;
        delivery_method?: string;
      }
    | null;
  const isPickup = shipping?.delivery_method === "pickup";
  const billing = order.billing_address ?? null;

  return (
    <>
      <Header />
      {/* Clear the cart when arriving from a successful Sumit redirect. */}
      {(isPaid || isProcessing) && <OrderCartCleaner />}
      {isPaid && (
        <OrderPurchaseTracker
          orderId={order.id}
          orderNumber={order.order_number}
          totalAgorot={order.total}
          shippingAgorot={order.shipping_cost}
          items={products.map((p) => ({
            item_id: p.id,
            item_name: p.title_he,
            price: p.price / 100,
            quantity: 1,
            currency: "ILS",
          }))}
        />
      )}
      <main
        className="flex-1"
        style={{ maxWidth: "72rem", margin: "0 auto", padding: "3rem 1rem", width: "100%" }}
      >
        {/* Status header — same typographic treatment as checkout, no red. */}
        <div className="text-center mb-10">
          {isConflict ? (
            <>
              <h1
                className="text-3xl font-bold mb-2"
                style={{ fontFamily: "var(--font-syne)", color: "#000000" }}
              >
                תקלה בהזמנה
              </h1>
              <p style={{ color: "#6B6B6B" }}>
                התשלום התקבל אבל הפריטים כבר נמכרו ללקוח אחר — נבצע החזר
                מלא לכרטיס תוך 3 ימי עסקים.
              </p>
            </>
          ) : isFailed ? (
            <>
              <h1
                className="text-3xl font-bold mb-2"
                style={{ fontFamily: "var(--font-syne)", color: "#000000" }}
              >
                התשלום נכשל
              </h1>
              {reservedMinutesLeft !== null && (
                <p style={{ color: "#6B6B6B" }}>
                  הפריטים שמורים עבורכם למשך {reservedMinutesLeft}{" "}
                  {reservedMinutesLeft === 1 ? "דקה" : "דקות"} נוספות
                </p>
              )}
            </>
          ) : isPaid ? (
            <>
              <h1 className="text-3xl font-bold mb-2" style={{ fontFamily: "var(--font-syne)" }}>
                תודה על ההזמנה!
              </h1>
              <p style={{ color: "#6B6B6B" }}>
                מספר הזמנה: <strong>#{order.order_number}</strong>
              </p>
            </>
          ) : isProcessing ? (
            <>
              <h1 className="text-3xl font-bold mb-2" style={{ fontFamily: "var(--font-syne)" }}>
                מעבדים את התשלום…
              </h1>
              <p style={{ color: "#6B6B6B" }}>
                הזמנה #{order.order_number} — רגע, זה יסתיים בתוך שניות
              </p>
              {/* Auto-refresh until the webhook lands */}
              <meta httpEquiv="refresh" content="4" />
            </>
          ) : (
            <>
              <h1 className="text-3xl font-bold mb-2" style={{ fontFamily: "var(--font-syne)" }}>
                ההזמנה ממתינה לתשלום
              </h1>
              <p style={{ color: "#6B6B6B" }}>
                מספר הזמנה: <strong>#{order.order_number}</strong>
              </p>
            </>
          )}
        </div>

        {/* Two-column layout mirroring the checkout page: summary on the
           visual LEFT (col-start-2 in RTL) with a right-side border that
           doubles as the separator, and details on the visual RIGHT. */}
        <div className="grid grid-cols-1 md:grid-cols-[1.35fr_1fr] gap-8 md:gap-12 items-start">
          {/* Summary column */}
          <aside
            className="md:col-start-2 md:row-start-1 self-start md:border-r md:pr-8"
            style={{ borderColor: "#ECECEC" }}
          >
            <div className="space-y-5">
              {/* Item rows */}
              <div className="space-y-4">
                {products.map((p) => (
                  <div key={p.id} className="flex items-center gap-3 text-sm">
                    <div
                      className="relative w-14 h-16 rounded-md overflow-hidden flex-shrink-0 bg-[#F5F5F5] border"
                      style={{ borderColor: "#ECECEC" }}
                    >
                      {p.images?.[0] && (
                        <Image
                          src={p.images[0]}
                          alt={p.title_he}
                          fill
                          className="object-cover"
                          sizes="56px"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="line-clamp-2 leading-snug font-medium">{p.title_he}</p>
                    </div>
                    {fmt(p.price)}
                  </div>
                ))}
              </div>

              {/* Totals */}
              <div className="pt-4 border-t space-y-3 text-sm" style={{ borderColor: "#ECECEC" }}>
                <div className="flex justify-between">
                  <span style={{ color: "#333333" }}>
                    סכום ביניים ·{" "}
                    {products.length === 1
                      ? "פריט 1"
                      : `${products.length} פריטים`}
                  </span>
                  {fmt(order.subtotal)}
                </div>
                <div className="flex justify-between items-center">
                  <span style={{ color: "#333333" }}>
                    {isPickup ? "איסוף עצמי" : "משלוח"}
                  </span>
                  {isPickup ? (
                    <span style={{ color: "#666666" }}>חינם</span>
                  ) : (
                    fmt(order.shipping_cost)
                  )}
                </div>
                <div
                  className="flex justify-between items-baseline font-bold text-base pt-3 border-t"
                  style={{ borderColor: "#ECECEC" }}
                >
                  <span>סך הכל</span>
                  <span className="flex items-baseline gap-2" dir="ltr">
                    {fmt(order.total)}
                    <span className="text-xs font-normal" style={{ color: "#6B6B6B" }}>
                      ILS
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </aside>

          {/* Details column — customer info, next-steps, CTA */}
          <div className="md:col-start-1 md:row-start-1 space-y-8">
            <section className="space-y-3">
              <h2 className="font-semibold text-base" style={{ fontFamily: "var(--font-syne)" }}>
                {isPickup ? "פרטי איסוף" : "פרטי משלוח"}
              </h2>
              <div className="text-sm space-y-1" style={{ color: "#666666" }}>
                <p style={{ color: "#000000" }}>{order.customer_name}</p>
                {isPickup ? (
                  <p>איסוף עצמי בתיאום מראש — ניצור איתכם קשר בוואטסאפ.</p>
                ) : (
                  <>
                    <p>
                      {shipping?.street}
                      {shipping?.house_number ? ` ${shipping.house_number}` : ""}
                      {shipping?.apartment ? `, דירה ${shipping.apartment}` : ""}
                      {shipping?.city ? `, ${shipping.city}` : ""}
                      {shipping?.postal_code ? `, ${shipping.postal_code}` : ""}
                    </p>
                    {/* Backwards compat: old orders stored entrance/floor in address_extra */}
                    {shipping?.address_extra && <p>{shipping.address_extra}</p>}
                  </>
                )}
                {!isPickup && isPaid && <p className="mt-2">זמן אספקה משוער: 3-5 ימי עסקים</p>}
              </div>
            </section>

            {billing && (
              <section className="space-y-3">
                <h2 className="font-semibold text-base" style={{ fontFamily: "var(--font-syne)" }}>
                  כתובת לחיוב
                </h2>
                <div className="text-sm space-y-1" style={{ color: "#666666" }}>
                  <p>
                    {billing.street}
                    {billing.city ? `, ${billing.city}` : ""}
                    {billing.postal_code ? `, ${billing.postal_code}` : ""}
                  </p>
                </div>
              </section>
            )}

            {isConflict ? (
              <section className="space-y-3">
                <h2 className="font-semibold text-base" style={{ fontFamily: "var(--font-syne)" }}>
                  מה קורה עכשיו
                </h2>
                <p className="text-sm" style={{ color: "#666666" }}>
                  אין צורך לעשות כלום — ההחזר יבוצע אוטומטית לכרטיס שבו
                  שילמתם ויופיע בחשבון תוך 3 ימי עסקים. מתנצלים על
                  התקלה, זה קורה מדי פעם עם פריטי וינטג׳ שיש מהם רק אחד.
                </p>
              </section>
            ) : isFailed ? (
              <section className="space-y-4">
                <h2 className="font-semibold text-base" style={{ fontFamily: "var(--font-syne)" }}>
                  מה עושים עכשיו?
                </h2>
                <p className="text-sm" style={{ color: "#666666" }}>
                  {reservedMinutesLeft !== null
                    ? `שמרנו עבורכם את הפריטים למשך ${reservedMinutesLeft} ${
                        reservedMinutesLeft === 1 ? "דקה" : "דקות"
                      } נוספות — נסו שוב עכשיו כדי שלא יילקחו על ידי לקוח אחר.`
                    : "אפשר לנסות שוב עם אמצעי תשלום אחר, או ליצור איתנו קשר ב-WhatsApp."}
                </p>
                <Link
                  href="/checkout"
                  className="block w-full py-4 text-center font-semibold text-sm rounded-lg transition-opacity hover:opacity-90"
                  style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
                >
                  נסו שוב
                </Link>
              </section>
            ) : isPaid ? (
              <section className="space-y-3">
                <h2 className="font-semibold text-base" style={{ fontFamily: "var(--font-syne)" }}>
                  מה הלאה?
                </h2>
                <p className="text-sm" style={{ color: "#666666" }}>
                  החשבונית נשלחה למייל שלך. הפריט ייארז וישלח בימים הקרובים.
                </p>
              </section>
            ) : null}

            <div className="flex flex-col items-start gap-3 pt-2">
              <a
                href={`https://wa.me/972500000000?text=${encodeURIComponent(
                  `שלום, הזמנה מספר #${order.order_number}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm hover:text-black transition-colors"
                style={{ color: "#6B6B6B" }}
              >
                שאלות? שלחו לנו WhatsApp
              </a>
              <Link
                href="/shop"
                className="text-sm font-semibold hover:opacity-80"
                style={{ color: "#000000" }}
              >
                המשך בקנייה →
              </Link>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
