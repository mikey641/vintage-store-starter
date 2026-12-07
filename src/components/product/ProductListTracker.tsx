"use client";

import { useEffect } from "react";
import { trackViewItemList, productToGAItem } from "@/lib/analytics";
import type { Product } from "@/lib/types";

// Fires GA4 `view_item_list` once per unique product-set-and-list-name
// combination per session. De-duped by hashing the product-id list so
// navigating to the same category twice doesn't double-count, but
// applying a filter (which changes the id set) fires a new event —
// which is what GA4 Exploration users expect for list-based funnels.
export default function ProductListTracker({
  products,
  listName,
}: {
  products: Product[];
  listName: string;
}) {
  useEffect(() => {
    if (products.length === 0) return;
    const ids = products.map((p) => p.id).join(",");
    const key = `ga4:view_item_list:${listName}:${ids}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // Private mode — fall through and fire anyway.
    }
    trackViewItemList({
      list_name: listName,
      items: products.map((p) => productToGAItem(p)),
    });
  }, [products, listName]);
  return null;
}
