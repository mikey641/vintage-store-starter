"use client";

import { useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import { useCartStore } from "@/lib/store";
import { useCartAvailability } from "@/lib/useCartAvailability";
import { SHIPPING_COST } from "@/lib/utils";
import {
  productToGAItem,
  trackRemoveFromCart,
  trackViewCart,
} from "@/lib/analytics";

// Matches the checkout page's price formatter exactly — a small isolated
// inline-flex span that renders "₪ 180.00" left-to-right regardless of
// the surrounding RTL bidi context.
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

export default function CartPage() {
  const items = useCartStore((s) => s.items);
  const removeItem = useCartStore((s) => s.removeItem);
  const unavailableIds = useCartAvailability();

  // Subtotal/total count only items we can actually sell — otherwise a
  // customer with a sold item in their cart would see the old price in
  // the summary and get a confusing 409 at checkout.
  const subtotal = items
    .filter((i) => !unavailableIds.has(i.product.id))
    .reduce((s, i) => s + i.product.price * i.quantity, 0);
  const total = subtotal + SHIPPING_COST;
  const hasUnavailable = unavailableIds.size > 0;
  const hasAvailable = items.length > unavailableIds.size;

  // GA4 `view_cart` — fires once per cart-snapshot per mount. Including
  // the full item list lets GA show cart composition in funnel reports.
  // Reading items.length (not items) keeps this from refiring on every
  // availability poll; the real-world failure mode we care about is
  // "opened cart" not "availability changed while looking at cart".
  useEffect(() => {
    if (items.length === 0) return;
    trackViewCart(
      items.map((i) => productToGAItem(i.product, i.quantity)),
      items.reduce((s, i) => s + i.product.price * i.quantity, 0),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length]);

  const removeOne = (productId: string) => {
    const entry = items.find((i) => i.product.id === productId);
    if (entry) trackRemoveFromCart(entry.product, entry.quantity);
    removeItem(productId);
  };

  const removeUnavailable = () => {
    unavailableIds.forEach((id) => removeOne(id));
  };

  if (items.length === 0) {
    return (
      <>
        <Header />
        <main className="flex-1 flex flex-col items-center justify-center py-20 px-4">
          <div className="text-center">
            <h1 className="text-3xl font-bold mb-2" style={{ fontFamily: "var(--font-syne)" }}>
              הסל שלך ריק
            </h1>
            <p className="mb-10" style={{ color: "#6B6B6B" }}>
              גלו פריטים מדהימים בחנות
            </p>
            <Link
              href="/shop"
              className="inline-block px-8 py-3 text-sm font-semibold rounded-lg"
              style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
            >
              לחנות
            </Link>
          </div>
        </main>
        <Footer />
      </>
    );
  }

  return (
    <>
      <Header />
      <main
        className="flex-1"
        style={{ maxWidth: "72rem", margin: "0 auto", padding: "2rem 1rem", width: "100%" }}
      >
        <h1 className="text-2xl font-bold mb-6" style={{ fontFamily: "var(--font-syne)" }}>
          סל הקניות
        </h1>

        {hasUnavailable && (
          <div
            className="mb-6 p-4 rounded-lg flex items-center justify-between gap-4 text-sm border"
            style={{ backgroundColor: "#FFFFFF", borderColor: "#DDDDDD", color: "#333333" }}
          >
            <span>
              חלק מהפריטים בסל כבר נמכרו ללקוחות אחרים ואינם זמינים יותר.
            </span>
            <button
              onClick={removeUnavailable}
              className="flex-shrink-0 px-3 py-1.5 text-xs font-semibold rounded-lg"
              style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
            >
              הסר פריטים שלא זמינים
            </button>
          </div>
        )}

        {/* Mirror the checkout layout exactly: summary sits on the visual
           LEFT in RTL via explicit col-start-2, items fill the wider
           1.35fr col-start-1 track on the visual RIGHT. The summary
           column has a right border that doubles as the vertical
           separator between the two columns. */}
        <div className="grid grid-cols-1 md:grid-cols-[1.35fr_1fr] gap-8 md:gap-12 items-start">
          {/* Summary — visual left */}
          <aside
            className="md:col-start-2 md:row-start-1 md:sticky md:top-4 self-start md:border-r md:pr-8"
            style={{ borderColor: "#ECECEC" }}
          >
            <div className="space-y-5">
              <h2 className="font-semibold text-base" style={{ fontFamily: "var(--font-syne)" }}>
                סיכום הזמנה
              </h2>

              <div className="space-y-3 text-sm pt-2">
                <div className="flex justify-between">
                  <span style={{ color: "#333333" }}>
                    סכום ביניים ·{" "}
                    {items.length === 1
                      ? "פריט 1"
                      : `${items.length} פריטים`}
                  </span>
                  {fmt(subtotal)}
                </div>
                <div className="flex justify-between">
                  <span style={{ color: "#333333" }}>משלוח</span>
                  {fmt(SHIPPING_COST)}
                </div>
                <div
                  className="flex justify-between items-baseline font-bold text-base pt-3 border-t"
                  style={{ borderColor: "#ECECEC" }}
                >
                  <span>סך הכל</span>
                  <span className="flex items-baseline gap-2" dir="ltr">
                    {fmt(total)}
                    <span className="text-xs font-normal" style={{ color: "#6B6B6B" }}>
                      ILS
                    </span>
                  </span>
                </div>
              </div>

              {hasUnavailable ? (
                <button
                  onClick={removeUnavailable}
                  className="block w-full py-4 text-center font-semibold text-sm rounded-lg transition-opacity hover:opacity-90"
                  style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
                >
                  הסירו פריטים שלא זמינים כדי להמשיך
                </button>
              ) : (
                <Link
                  href="/checkout"
                  aria-disabled={!hasAvailable}
                  onClick={(e) => {
                    if (!hasAvailable) e.preventDefault();
                  }}
                  className="block w-full py-4 text-center font-semibold text-sm rounded-lg transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: "#000000",
                    color: "#FFFFFF",
                    opacity: hasAvailable ? 1 : 0.5,
                    pointerEvents: hasAvailable ? undefined : "none",
                  }}
                >
                  המשך לתשלום
                </Link>
              )}

              <Link
                href="/shop"
                className="block text-center text-sm hover:text-black transition-colors"
                style={{ color: "#6B6B6B" }}
              >
                המשך בקנייה
              </Link>
            </div>
          </aside>

          {/* Items — visual right */}
          <div className="md:col-start-1 md:row-start-1 space-y-4">
            {items.map(({ product }) => {
              const unavailable = unavailableIds.has(product.id);
              return (
                <div
                  key={product.id}
                  className="flex gap-4 items-center py-4 border-b"
                  style={{
                    borderColor: "#ECECEC",
                    opacity: unavailable ? 0.55 : 1,
                  }}
                >
                  <Link
                    href={`/shop/${product.slug}`}
                    className="relative w-20 h-28 flex-shrink-0 overflow-hidden rounded-md bg-[#F5F5F5] border"
                    style={{ borderColor: "#ECECEC" }}
                  >
                    <Image
                      src={product.images?.[0] ?? "/placeholder-product.jpg"}
                      alt={product.title_he}
                      fill
                      className="object-cover"
                      style={unavailable ? { filter: "grayscale(100%)" } : undefined}
                    />
                  </Link>

                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <Link
                      href={`/shop/${product.slug}`}
                      className="font-medium text-sm hover:underline"
                      style={
                        unavailable
                          ? { textDecoration: "line-through" }
                          : undefined
                      }
                    >
                      {product.title_he}
                    </Link>
                    {product.size && (
                      <span className="text-xs" style={{ color: "#6B6B6B" }}>
                        מידה: {product.size}
                      </span>
                    )}
                    {product.brand && (
                      <span className="text-xs" style={{ color: "#6B6B6B" }}>
                        {product.brand}
                      </span>
                    )}
                    {unavailable && (
                      <span className="text-xs font-semibold" style={{ color: "#333333" }}>
                        נמכר ללקוח אחר
                      </span>
                    )}
                    <button
                      onClick={() => removeOne(product.id)}
                      className="text-xs hover:text-black transition-colors self-start mt-auto"
                      style={{ color: "#6B6B6B" }}
                    >
                      הסר
                    </button>
                  </div>

                  <span
                    className="flex-shrink-0 font-medium"
                    style={{
                      textDecoration: unavailable ? "line-through" : undefined,
                    }}
                  >
                    {fmt(product.price)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
