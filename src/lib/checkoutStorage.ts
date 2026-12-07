import type { CheckoutFormData } from "./types";

/**
 * localStorage key used by the checkout page to persist the customer's
 * contact + shipping details between visits. Shared so other client-side
 * code (e.g. the order-page cart cleaner) can wipe it after a successful
 * payment without hardcoding the string.
 */
export const CHECKOUT_FORM_KEY = "vs-checkout-form-v1";

export const EMPTY_CHECKOUT_FORM: CheckoutFormData = {
  customer_name: "",
  customer_phone: "",
  customer_email: "",
  street: "",
  house_number: "",
  apartment: "",
  city: "",
  postal_code: "",
  billing_street: "",
  billing_city: "",
  billing_postal_code: "",
};

/** Read the saved form from localStorage. Returns EMPTY_CHECKOUT_FORM on any failure. */
export function loadCheckoutForm(): CheckoutFormData {
  if (typeof window === "undefined") return EMPTY_CHECKOUT_FORM;
  try {
    const raw = window.localStorage.getItem(CHECKOUT_FORM_KEY);
    if (!raw) return EMPTY_CHECKOUT_FORM;
    const parsed = JSON.parse(raw) as Partial<CheckoutFormData>;
    return { ...EMPTY_CHECKOUT_FORM, ...parsed };
  } catch {
    return EMPTY_CHECKOUT_FORM;
  }
}

export function saveCheckoutForm(form: CheckoutFormData): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CHECKOUT_FORM_KEY, JSON.stringify(form));
  } catch {
    // Quota exceeded / private mode — not worth blowing up checkout over.
  }
}

export function clearCheckoutForm(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(CHECKOUT_FORM_KEY);
  } catch {
    /* noop */
  }
}
