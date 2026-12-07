"use client";

import { useEffect } from "react";
import { trackViewItem } from "@/lib/analytics";
import type { Product } from "@/lib/types";

// Fires GA4 `view_item` once per product-slug per session. Session-scoped
// de-dupe so reloading the page doesn't inflate the count but the same
// customer viewing the same item tomorrow (a real re-engagement signal)
// still registers. Using sessionStorage rather than a plain useEffect
// guard because React Strict Mode double-invokes effects in dev.
export default function ProductViewTracker({ product }: { product: Product }) {
  useEffect(() => {
    const key = `ga4:view_item:${product.id}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // Private-mode Safari can throw; firing unconditionally is still
      // better than firing never.
    }
    trackViewItem(product);
  }, [product]);
  return null;
}
