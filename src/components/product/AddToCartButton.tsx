"use client";

import { useEffect, useState } from "react";
import { useCartStore } from "@/lib/store";
import { trackAddToCart } from "@/lib/analytics";
import type { Product } from "@/lib/types";

export default function AddToCartButton({ product }: { product: Product }) {
  const items = useCartStore((s) => s.items);
  const [hasMounted, setHasMounted] = useState(false);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  const inCart = hasMounted && items.some((i) => i.product.id === product.id);

  function handleClick() {
    // Read latest state directly to avoid stale closures / hydration timing issues.
    const state = useCartStore.getState();
    const alreadyInCart = state.items.some((i) => i.product.id === product.id);
    if (alreadyInCart) {
      state.removeItem(product.id);
    } else {
      state.addItem(product);
      trackAddToCart(product);
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className="w-full py-4 font-semibold text-sm uppercase tracking-wider rounded-lg transition-all sticky bottom-4 md:relative md:bottom-auto"
      style={{
        backgroundColor: inCart ? "#ECECEC" : "#000000",
        color: inCart ? "#666666" : "#FFFFFF",
        cursor: "pointer",
      }}
    >
      {inCart ? "✓ נוסף לסל — הסר" : "הוספה לסל"}
    </button>
  );
}
