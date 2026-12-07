"use client";

import { useEffect } from "react";
import { useCartStore } from "@/lib/store";
import { clearCheckoutForm } from "@/lib/checkoutStorage";

/**
 * Clears cart + persisted checkout form on mount. Rendered from the order
 * confirmation page after a successful payment redirect — at that point
 * the cart is stale (products are sold) and the checkout form is no longer
 * worth preserving. We deliberately do NOT clear on failed payments so the
 * customer can retry without re-entering their details.
 */
export default function OrderCartCleaner() {
  const clearCart = useCartStore((s) => s.clearCart);
  useEffect(() => {
    clearCart();
    clearCheckoutForm();
  }, [clearCart]);
  return null;
}
