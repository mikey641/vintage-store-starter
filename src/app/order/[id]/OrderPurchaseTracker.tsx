"use client";

import { useEffect } from "react";
import { trackPurchase, type GAItem } from "@/lib/analytics";

interface Props {
  orderId: string;
  orderNumber: string | number;
  totalAgorot: number;
  shippingAgorot: number;
  items: GAItem[];
}

// Fires GA4 `purchase` once per order. Guarded via localStorage keyed on
// the order id so a page refresh or a back-forward navigation doesn't
// double-count the transaction.
export default function OrderPurchaseTracker(props: Props) {
  useEffect(() => {
    const key = `ga4:purchase:${props.orderId}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      // Private-mode Safari can throw on setItem — firing once per session
      // is still better than never.
    }
    trackPurchase({
      orderId: props.orderId,
      orderNumber: props.orderNumber,
      totalAgorot: props.totalAgorot,
      shippingAgorot: props.shippingAgorot,
      items: props.items,
    });
  }, [props.orderId, props.orderNumber, props.totalAgorot, props.shippingAgorot, props.items]);
  return null;
}
