"use client";

import { useEffect, useState } from "react";
import { useCartStore } from "./store";
import { loadOwnOrderId } from "./cartOwnership";

/**
 * Returns the set of product ids in the current cart that are no longer
 * buyable — items sold, unlisted, or reserved for a *different* customer.
 * Items reserved for the current session's own order (see cartOwnership)
 * are treated as buyable, matching the cart page behavior.
 *
 * Shared across the cart page and the Header dropdown so both UIs stay in
 * sync. Each consumer gets its own fetch (small duplicate cost, but
 * decoupled), driven by the stable cart id key so it re-runs only when
 * the set of cart ids changes.
 */
export function useCartAvailability(): Set<string> {
  const items = useCartStore((s) => s.items);
  const itemIdKey = items
    .map((i) => i.product.id)
    .sort()
    .join(",");
  const [unavailableIds, setUnavailableIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!itemIdKey) {
      setUnavailableIds(new Set());
      return;
    }
    const ids = itemIdKey.split(",");
    const orderId = loadOwnOrderId();
    let cancelled = false;
    fetch("/api/cart/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: ids, orderId }),
    })
      .then((r) => (r.ok ? r.json() : { states: {} }))
      .then(
        (body: {
          states?: Record<string, "available" | "mine" | "unavailable">;
        }) => {
          if (cancelled) return;
          const states = body.states ?? {};
          const next = new Set<string>();
          for (const id of ids) {
            if (states[id] !== "available" && states[id] !== "mine") {
              next.add(id);
            }
          }
          setUnavailableIds(next);
        }
      )
      .catch(() => {
        // Network error: don't flag anything — better to let the server
        // reject at checkout than wrongly grey-out a buyable item offline.
        if (!cancelled) setUnavailableIds(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [itemIdKey]);

  return unavailableIds;
}
