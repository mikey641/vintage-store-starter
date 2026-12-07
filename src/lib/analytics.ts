import type { Product } from "./types";

// GA4 item shape — a subset of the spec that matches what we have in
// the catalog (prices are stored in agorot, GA wants decimal shekels).
export type GAItem = {
  item_id: string;
  item_name: string;
  price: number;
  quantity: number;
  item_category?: string;
  currency: "ILS";
};

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

// Dispatch via window.gtag — it's the only form gtag.js treats as a
// command (it pushes the real `arguments` object onto dataLayer, which
// the loader recognizes; plain arrays pushed directly are ignored).
// If this fires before the loader has defined window.gtag, the inline
// bootstrap in GoogleAnalytics.tsx has already installed a stub that
// queues calls, so events aren't lost during the race.
function track(event: string, params: Record<string, unknown>) {
  if (typeof window === "undefined") return;
  window.gtag?.("event", event, params);
}

export function trackPageView(args: { page_path: string; page_location: string; page_title: string; id: string }) {
  if (typeof window === "undefined") return;
  window.gtag?.("event", "page_view", {
    page_path: args.page_path,
    page_location: args.page_location,
    page_title: args.page_title,
    send_to: args.id,
  });
}

export function productToGAItem(product: Product, quantity = 1): GAItem {
  return {
    item_id: product.id,
    item_name: product.title_he,
    price: product.price / 100,
    quantity,
    item_category: product.category,
    currency: "ILS",
  };
}

export function trackAddToCart(product: Product) {
  const item = productToGAItem(product);
  track("add_to_cart", {
    currency: "ILS",
    value: item.price,
    items: [item],
  });
}

export function trackRemoveFromCart(product: Product, quantity = 1) {
  const item = productToGAItem(product, quantity);
  track("remove_from_cart", {
    currency: "ILS",
    value: item.price * quantity,
    items: [item],
  });
}

export function trackViewItem(product: Product) {
  const item = productToGAItem(product);
  track("view_item", {
    currency: "ILS",
    value: item.price,
    items: [item],
  });
}

export function trackViewItemList(args: {
  items: GAItem[];
  /** Optional list name like "shop-women-tops" — lets GA split funnel by list. */
  list_name?: string;
}) {
  track("view_item_list", {
    item_list_name: args.list_name,
    items: args.items,
  });
}

export function trackViewCart(items: GAItem[], totalAgorot: number) {
  track("view_cart", {
    currency: "ILS",
    value: totalAgorot / 100,
    items,
  });
}

export function trackBeginCheckout(items: GAItem[], totalAgorot: number) {
  track("begin_checkout", {
    currency: "ILS",
    value: totalAgorot / 100,
    items,
  });
}

export function trackAddShippingInfo(
  items: GAItem[],
  totalAgorot: number,
  shippingTier: "ship" | "pickup",
) {
  track("add_shipping_info", {
    currency: "ILS",
    value: totalAgorot / 100,
    shipping_tier: shippingTier,
    items,
  });
}

export function trackAddPaymentInfo(items: GAItem[], totalAgorot: number) {
  track("add_payment_info", {
    currency: "ILS",
    value: totalAgorot / 100,
    items,
  });
}

// Custom event — not in the GA4 recommended schema but GA accepts any
// snake_cased name and surfaces it in Events / Explorations. Keep the
// `source` so we can split "home hero" vs "checkout opt-in" funnels.
export function trackNewsletterSignup(source: "home" | "checkout" | "unknown") {
  track("newsletter_signup", { method: source });
}

export function trackPurchase(args: {
  orderId: string;
  orderNumber: string | number;
  totalAgorot: number;
  shippingAgorot: number;
  items: GAItem[];
}) {
  track("purchase", {
    transaction_id: String(args.orderNumber),
    value: args.totalAgorot / 100,
    shipping: args.shippingAgorot / 100,
    currency: "ILS",
    items: args.items,
  });
}
