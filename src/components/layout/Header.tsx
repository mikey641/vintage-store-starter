"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useCartStore } from "@/lib/store";
import { useCartAvailability } from "@/lib/useCartAvailability";
import { formatPrice } from "@/lib/utils";
import { trackRemoveFromCart } from "@/lib/analytics";
import SearchBar from "./SearchBar";

export default function Header() {
  const itemCount = useCartStore((s) => s.itemCount());
  const items = useCartStore((s) => s.items);
  const removeItem = useCartStore((s) => s.removeItem);
  const unavailableIds = useCartAvailability();
  // Dropdown total ignores unavailable items so the number matches the
  // cart page and the customer isn't promised a price they can't pay.
  const total = items
    .filter((i) => !unavailableIds.has(i.product.id))
    .reduce((s, i) => s + i.product.price * i.quantity, 0);
  const hasUnavailable = items.some((i) => unavailableIds.has(i.product.id));
  const [cartOpen, setCartOpen] = useState(false);
  const [hasMounted, setHasMounted] = useState(false);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  return (
    <header
      className="border-b"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 50,
        backgroundColor: "#FFFFFF",
        borderColor: "#ECECEC",
      }}
    >
      <div
        className="h-20 md:h-24 grid items-center"
        style={{
          maxWidth: "110rem",
          width: "100%",
          margin: "0 auto",
          padding: "0 1.5rem",
          gridTemplateColumns: "1fr auto 1fr",
        }}
      >
        {/* Nav — start = right in RTL. Desktop only; mobile leaves this empty. */}
        <div style={{ justifySelf: "start" }} className="flex items-center">
          <nav
            className="hidden md:flex items-center gap-6 text-sm"
            style={{ color: "#666666" }}
          >
            <Link href="/about" className="hover:text-black transition-colors">
              אודות
            </Link>
          </nav>
        </div>

        {/* Logo — true center column */}
        <Link
          href="/"
          className="text-4xl md:text-5xl font-bold tracking-tight whitespace-nowrap"
          style={{ fontFamily: "var(--font-syne)", color: "#000000", justifySelf: "center" }}
        >
          VINTAGE STORE
        </Link>

        {/* Cart — end = left in RTL */}
        <div className="flex items-center gap-4" style={{ justifySelf: "end" }}>
          <SearchBar />
          <div
            className="relative"
            onMouseEnter={() => setCartOpen(true)}
            onMouseLeave={() => setCartOpen(false)}
          >
            <Link
              href="/cart"
              aria-label={
                hasMounted && itemCount > 0
                  ? `סל קניות (${itemCount} פריטים)`
                  : "סל קניות"
              }
              className="relative flex items-center gap-1 text-sm transition-colors"
            >
              <CartIcon />
              {hasMounted && itemCount > 0 && (
                <span
                  className="absolute -top-2 -left-2 w-5 h-5 rounded-full text-xs flex items-center justify-center text-white"
                  style={{ backgroundColor: "#000000" }}
                >
                  {itemCount}
                </span>
              )}
            </Link>

            {cartOpen && (
              <div
                style={{
                  position: "absolute",
                  top: "100%",
                  insetInlineEnd: 0,
                  width: "20rem",
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #ECECEC",
                  boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
                  zIndex: 60,
                }}
              >
                {items.length === 0 ? (
                  <div className="p-6 text-center text-sm" style={{ color: "#6B6B6B" }}>
                    הסל ריק
                  </div>
                ) : (
                  <>
                    {hasUnavailable && (
                      <div
                        className="px-3 py-2 text-[11px] leading-snug border-b"
                        style={{
                          backgroundColor: "#FFFFFF",
                          color: "#333333",
                          borderColor: "#ECECEC",
                        }}
                      >
                        חלק מהפריטים כבר נמכרו ללקוחות אחרים
                      </div>
                    )}
                    <div className="max-h-80 overflow-y-auto">
                      {items.map(({ product }) => {
                        const unavailable = unavailableIds.has(product.id);
                        return (
                          <div
                            key={product.id}
                            className="flex items-center gap-3 p-3 border-b"
                            style={{
                              borderColor: "#ECECEC",
                              opacity: unavailable ? 0.55 : 1,
                            }}
                          >
                            <div
                              className="relative flex-shrink-0 overflow-hidden"
                              style={{
                                width: "3rem",
                                height: "4rem",
                                backgroundColor: "#F5F5F5",
                              }}
                            >
                              {product.images?.[0] && (
                                <Image
                                  src={product.images[0]}
                                  alt={product.title_he}
                                  fill
                                  sizes="48px"
                                  className="object-cover"
                                  style={
                                    unavailable
                                      ? { filter: "grayscale(100%)" }
                                      : undefined
                                  }
                                />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p
                                className="text-xs uppercase tracking-wide truncate"
                                style={{
                                  color: "#000000",
                                  textDecoration: unavailable
                                    ? "line-through"
                                    : undefined,
                                }}
                              >
                                {product.title_he}
                              </p>
                              {unavailable ? (
                                <p
                                  className="text-[11px] mt-0.5 font-semibold"
                                  style={{ color: "#333333" }}
                                >
                                  נמכר ללקוח אחר
                                </p>
                              ) : (
                                <p
                                  className="text-xs mt-0.5"
                                  style={{ color: "#666666" }}
                                >
                                  {formatPrice(product.price)}
                                </p>
                              )}
                            </div>
                            <button
                              onClick={() => {
                                const entry = items.find(
                                  (i) => i.product.id === product.id,
                                );
                                if (entry) {
                                  trackRemoveFromCart(entry.product, entry.quantity);
                                }
                                removeItem(product.id);
                              }}
                              aria-label="הסר"
                              className="text-xs p-1 transition-opacity hover:opacity-60"
                              style={{ color: "#6B6B6B" }}
                            >
                              ×
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    <div className="p-3" style={{ backgroundColor: "#FAFAFA" }}>
                      <div className="flex items-center justify-between mb-3 text-sm">
                        <span style={{ color: "#000000" }}>סה״כ</span>
                        <span className="font-semibold" style={{ color: "#000000" }}>
                          {formatPrice(total)}
                        </span>
                      </div>
                      <Link
                        href="/cart"
                        className="block w-full text-center py-2.5 text-xs uppercase tracking-wider font-semibold transition-opacity hover:opacity-80"
                        style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
                      >
                        לצפייה בסל
                      </Link>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

        </div>
      </div>

    </header>
  );
}

function CartIcon() {
  return (
    <svg width="24" height="24" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 3h1.386c.51 0 .955.343 1.087.835l.383 1.437M7.5 14.25a3 3 0 0 0-3 3h15.75m-12.75-3h11.218c1.121-2.3 2.1-4.684 2.924-7.138a60.114 60.114 0 0 0-16.536-1.84M7.5 14.25 5.106 5.272M6 20.25a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Zm12.75 0a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Z" />
    </svg>
  );
}

