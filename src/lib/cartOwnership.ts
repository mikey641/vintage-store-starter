// Session-scoped "this is my order" marker.
//
// When the customer submits checkout, the server reserves their items and
// returns an order id. We save that id to sessionStorage so that if they
// hit Back in the browser and land on the cart again, /api/cart/check can
// distinguish their own reservation ("mine", still buyable in the cart UI)
// from another customer's reservation ("unavailable", greyed out).
//
// sessionStorage is intentional: it survives navigation within the same
// tab (back button from the payment page or the order page) but dies when
// the tab closes, which matches the rough lifetime of a reservation hold.

const KEY = "vs-last-order-v1";

export function saveOwnOrderId(orderId: string): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(KEY, orderId);
  } catch {
    // Quota/privacy modes — silently ignore, the worst case is the edge
    // case reverts to "nמכר ללקוח אחר", which was the old behavior.
  }
}

export function loadOwnOrderId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearOwnOrderId(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
}
