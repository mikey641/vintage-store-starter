"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useCartStore } from "@/lib/store";
import { trackAddToCart } from "@/lib/analytics";
import type { Product } from "@/lib/types";

const PLACEHOLDER = "/placeholder-product.jpg";

// Bidi-isolated ₪ price so RTL doesn't flip the symbol to the wrong side.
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

interface ProductCardProps {
  product: Product;
}

export default function ProductCard({ product }: ProductCardProps) {
  const cartItems = useCartStore((s) => s.items);
  const [hasMounted, setHasMounted] = useState(false);
  // Mobile preview: any touch on the image (including the brief contact
  // a finger makes while scrolling past) flips to the secondary photo,
  // mirroring the desktop hover behavior. Reverts on touchend/cancel.
  const [touched, setTouched] = useState(false);
  const touchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  const inCart = hasMounted && cartItems.some((i) => i.product.id === product.id);
  const isSold = product.status === "sold";

  function toggleCart(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const state = useCartStore.getState();
    const already = state.items.some((i) => i.product.id === product.id);
    if (already) {
      state.removeItem(product.id);
    } else {
      state.addItem(product);
      trackAddToCart(product);
    }
  }

  // Minimal card: show images[0] by default, fade to images[1] on hover
  // (Pull&Bear pattern). No arrows, no dots — anyone wanting more detail
  // taps through to the product page where the full gallery lives.
  const primary = product.images?.[0] ?? PLACEHOLDER;
  const secondary = product.images?.[1] ?? null;
  // object-cover crops a portrait pant to 3:4 — top-anchor cuts the
  // legs, bottom-anchor cuts the waistband. For bottoms/skirts show
  // the WHOLE garment with object-contain; the letterbox is the card's
  // own #F8F8F8 so it blends. Upper-body items keep the full-bleed
  // cover (top-anchored) since they fill the frame well.
  const imgFit =
    product.category === "bottom" || product.category === "skirt"
      ? "object-contain"
      : "object-cover object-top";

  return (
    <div
      className="group flex flex-col"
      data-touched={touched ? "true" : undefined}
    >
      {/* Image + quick-add button share a relative wrapper so the button
         is anchored to the image bottom regardless of info-section height
         (cards with vs. without a size line have different total heights). */}
      {/* Image container: aspect-[3/4] + overflow-hidden ensures the + button
         is always clipped to the photo frame regardless of card height. The
         Link fills the container absolutely so the button can sit beside it
         as a sibling (not inside an <a>) while still being inside the frame. */}
      <div
        className="relative aspect-[3/4] overflow-hidden"
        style={{ backgroundColor: "#F8F8F8", borderRadius: "4px", boxShadow: "inset 0 0 24px 8px #F8F8F8" }}
        onPointerDown={() => {
          if (!secondary) return;
          if (touchTimer.current) clearTimeout(touchTimer.current);
          setTouched(true);
          touchTimer.current = setTimeout(() => setTouched(false), 1200);
        }}
      >
        <Link href={`/shop/${product.slug}`} className="absolute inset-0 block">
          <Image
            src={primary}
            alt={product.title_he}
            fill
            sizes="(max-width: 768px) 50vw, 25vw"
            className={`${imgFit} transition-opacity duration-500 ${
              secondary
                ? "group-hover:opacity-0 group-data-[touched=true]:opacity-0"
                : "group-hover:scale-[1.02]"
            }`}
          />
          {secondary && (
            <Image
              src={secondary}
              alt=""
              fill
              sizes="(max-width: 768px) 50vw, 25vw"
              className={`absolute inset-0 ${imgFit} opacity-0 transition-opacity duration-500 group-hover:opacity-100 group-data-[touched=true]:opacity-100`}
              aria-hidden="true"
            />
          )}
        </Link>

        {isSold && (
          <div className="absolute inset-0 flex items-center justify-center" style={{ backgroundColor: "rgba(255,255,255,0.7)" }}>
            <span className="text-xs uppercase tracking-[0.2em] font-semibold" style={{ color: "#000" }}>
              SOLD
            </span>
          </div>
        )}
        {product.condition === "B" && !isSold && (
          <span
            className="absolute top-2 right-2 text-[10px] uppercase tracking-wider px-1.5 py-0.5"
            style={{ backgroundColor: "#FFFFFF", color: "#000" }}
          >
            B
          </span>
        )}
        {!isSold && (
          <button
            type="button"
            onClick={toggleCart}
            aria-label={inCart ? "הסר מהסל" : "הוסף לסל"}
            className="absolute w-7 h-7 rounded-full flex items-center justify-center transition-opacity hover:opacity-80"
            style={{
              bottom: "0.5rem",
              insetInlineStart: "0.5rem",
              backgroundColor: inCart ? "#000000" : "#FFFFFF",
              color: inCart ? "#FFFFFF" : "#000000",
              boxShadow: "0 1px 3px rgba(0,0,0,0.12)",
              cursor: "pointer",
            }}
          >
            {inCart ? (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
            )}
          </button>
        )}
      </div>

      {/* Info — centered, minimal */}
      <div className="pt-2 pb-1 text-center">
        <Link href={`/shop/${product.slug}`}>
          <h3 className="text-[11px] font-medium uppercase tracking-wide line-clamp-1" style={{ color: "#000" }}>
            {product.title_he}
          </h3>
        </Link>
        {/* Listing shows the unified bucket (38 / S). The verbatim tag
            size lives on the product detail page. */}
        {product.size_bucket && product.size_bucket !== "ONE SIZE" && (
          <p className="text-[11px] mt-0.5" style={{ color: "#666" }}>
            {product.size_estimated ? "מידה משוערת" : "מידה"}: {product.size_bucket}
          </p>
        )}
        <p className="text-[11px] mt-0.5" style={{ color: "#666" }}>
          {fmt(product.price)}
        </p>
        {product.brand && (
          <p
            className="text-[11px] mt-0.5 uppercase tracking-wide"
            style={{ color: "#999" }}
          >
            {product.brand}
          </p>
        )}
      </div>
    </div>
  );
}
