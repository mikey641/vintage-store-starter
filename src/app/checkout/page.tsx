"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import { useCartStore } from "@/lib/store";
import {
  SHIPPING_COST,
  normalizePhone,
  isValidIsraeliMobile,
} from "@/lib/utils";
import {
  EMPTY_CHECKOUT_FORM,
  loadCheckoutForm,
  saveCheckoutForm,
} from "@/lib/checkoutStorage";
import { saveOwnOrderId } from "@/lib/cartOwnership";
import {
  productToGAItem,
  trackAddPaymentInfo,
  trackAddShippingInfo,
  trackBeginCheckout,
  trackNewsletterSignup,
} from "@/lib/analytics";
import type { CheckoutFormData } from "@/lib/types";

export default function CheckoutPage() {
  const router = useRouter();
  const items = useCartStore((s) => s.items);
  const subtotal = useCartStore((s) => s.total());
  // Delivery method picked in the "דרך משלוח" section. `pickup` waives the
  // shipping fee and hides the shipping-address section (the customer picks
  // the order up in person) — the API needs to mirror this to avoid
  // charging shipping server-side.
  const [deliveryMethod, setDeliveryMethod] = useState<"ship" | "pickup">("ship");
  const effectiveShipping = deliveryMethod === "pickup" ? 0 : SHIPPING_COST;
  const total = subtotal + effectiveShipping;

  // Checkout-local price format: "₪ 180.00" with two decimals, matches the
  // reference design. Returned as JSX (not a string) because rendering a
  // string like "₪ 180.00" inside an RTL document reorders the ₪ to the
  // visual right due to bidi. Splitting currency and amount into two flex
  // children with an explicit inline-flex wrapper pins the visual order
  // to "₪ first, number second" regardless of surrounding direction.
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

  const [form, setForm] = useState<CheckoutFormData>(EMPTY_CHECKOUT_FORM);
  const [hydrated, setHydrated] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Marketing checkbox is fired to /api/newsletter/subscribe on successful
  // order submit (fire-and-forget, never blocks checkout).
  const [marketingOptIn, setMarketingOptIn] = useState(true);
  const [saveInfo, setSaveInfo] = useState(true);
  const [billingSame, setBillingSame] = useState(true);
  const [discountCode, setDiscountCode] = useState("");
  const [discountMessage, setDiscountMessage] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [applyingDiscount, setApplyingDiscount] = useState(false);
  const [showShippingInfo, setShowShippingInfo] = useState(false);

  // Final amount after discount. The discount is subtracted from the
  // whole cart (subtotal + shipping) — this is the same formula the
  // server uses to set order.total. Important for free_shipping coupons
  // where discount_amount equals shipping_cost: a ₪1 product + ₪35
  // shipping − ₪35 discount = ₪1, not ₪35.
  const finalTotal = Math.max(0, subtotal + effectiveShipping - discountAmount);

  async function applyDiscount() {
    const code = discountCode.trim();
    if (!code) {
      setDiscountMessage("");
      return;
    }
    setApplyingDiscount(true);
    setDiscountMessage("");
    try {
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, subtotal, shipping_cost: effectiveShipping }),
      });
      const data = (await res.json()) as
        | { ok: true; code: string; discount_amount: number }
        | { ok: false; error: string };
      if (!data.ok) {
        setAppliedCoupon(null);
        setDiscountAmount(0);
        setDiscountMessage(data.error);
        return;
      }
      setAppliedCoupon(data.code);
      setDiscountAmount(data.discount_amount);
      setDiscountMessage("");
    } catch {
      setDiscountMessage("שגיאה בבדיקת קוד ההנחה");
    } finally {
      setApplyingDiscount(false);
    }
  }

  function removeDiscount() {
    setAppliedCoupon(null);
    setDiscountAmount(0);
    setDiscountCode("");
    setDiscountMessage("");
  }

  useEffect(() => {
    setForm(loadCheckoutForm());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated && saveInfo) saveCheckoutForm(form);
  }, [form, hydrated, saveInfo]);

  useEffect(() => {
    if (items.length === 0 && !submitting) {
      router.replace("/cart");
    }
  }, [items.length, submitting, router]);

  // GA4 `begin_checkout` — fires once per checkout-load. We key the
  // de-dupe on a hash of the cart id list so reloading the page doesn't
  // re-fire, but returning with a changed cart does. Using
  // sessionStorage rather than a plain useEffect guard because Strict
  // Mode double-invokes effects in dev.
  useEffect(() => {
    if (items.length === 0) return;
    const ids = items.map((i) => i.product.id).sort().join(",");
    const key = `ga4:begin_checkout:${ids}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // Private mode — fire anyway.
    }
    trackBeginCheckout(
      items.map((i) => productToGAItem(i.product, i.quantity)),
      total,
    );
    // Intentional: only re-evaluate when the cart composition changes,
    // not when total changes for a quantity bump alone (the key dedupes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // `add_shipping_info` fires whenever the customer picks/switches the
  // delivery method — GA treats ship vs pickup as distinct shipping
  // tiers for funnel analysis.
  useEffect(() => {
    if (items.length === 0) return;
    trackAddShippingInfo(
      items.map((i) => productToGAItem(i.product, i.quantity)),
      total,
      deliveryMethod,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deliveryMethod]);

  // Self-pickup has no shipping address, so "same as shipping" is
  // meaningless — force the customer into the separate-billing path as
  // soon as they flip to pickup, and flip them back when they return to
  // ship-to-home so the default doesn't get stuck.
  useEffect(() => {
    if (deliveryMethod === "pickup") {
      setBillingSame(false);
    } else {
      setBillingSame(true);
    }
  }, [deliveryMethod]);

  // Re-validate the applied coupon when shipping changes — a
  // free_shipping coupon is meaningless on pickup, and a fixed/% one's
  // discount might shift if subtotal logic ever depends on shipping. We
  // don't put this in applyDiscount() because the trigger here is a
  // delivery-method toggle, not the user clicking apply.
  useEffect(() => {
    if (!appliedCoupon) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/coupons/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: appliedCoupon,
            subtotal,
            shipping_cost: effectiveShipping,
          }),
        });
        const data = (await res.json()) as
          | { ok: true; code: string; discount_amount: number }
          | { ok: false; error: string };
        if (cancelled) return;
        if (!data.ok) {
          setAppliedCoupon(null);
          setDiscountAmount(0);
          setDiscountMessage(data.error);
        } else {
          setDiscountAmount(data.discount_amount);
        }
      } catch {
        // Network blip — leave the prior discount in place; server will
        // re-check at submit time anyway.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveShipping, subtotal]);


  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const phoneDigits = normalizePhone(form.customer_phone);
    if (!isValidIsraeliMobile(phoneDigits)) {
      setError("מספר טלפון לא תקין — יש להזין מספר נייד ישראלי (למשל 0501234567)");
      return;
    }

    setSubmitting(true);

    try {
      // Self-pickup: there is no shipping address, so we blank the
      // shipping fields before sending. The API also branches on
      // delivery_method and won't charge the shipping fee.
      const shippingFields =
        deliveryMethod === "pickup"
          ? { street: "", house_number: "", apartment: "", city: "", postal_code: "" }
          : {};

      // Only forward the billing_* fields when the customer explicitly
      // chose a separate billing address — otherwise the API stores
      // billing_address = null meaning "same as shipping". With pickup,
      // billingSame is forced false, so the billing_* fields always go
      // through.
      const payload = {
        ...form,
        ...shippingFields,
        customer_phone: phoneDigits,
        delivery_method: deliveryMethod,
        items: items.map((i) => i.product.id),
        // Server re-validates the coupon and recomputes the discount —
        // we only forward the code, never an amount.
        coupon_code: appliedCoupon ?? undefined,
        ...(billingSame
          ? {
              billing_street: undefined,
              billing_city: undefined,
              billing_postal_code: undefined,
            }
          : {}),
      };

      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const { error: apiError } = await res
          .json()
          .catch(() => ({ error: null }));
        throw new Error(apiError || "שגיאה ביצירת ההזמנה");
      }

      const { paymentUrl, orderId } = await res.json();
      if (orderId) saveOwnOrderId(orderId);

      // `add_payment_info` — customer successfully completed the form
      // and the server accepted the order. Firing it here (not before
      // the redirect-return) gives a clean funnel shape: begin_checkout
      // → add_shipping_info → add_payment_info → purchase, with the
      // drop-off between payment_info and purchase attributable to
      // payment-provider failures.
      trackAddPaymentInfo(
        items.map((i) => productToGAItem(i.product, i.quantity)),
        finalTotal,
      );

      // Fire-and-forget newsletter signup. We deliberately don't await
      // this — the customer is about to be redirected to the payment
      // form, and a slow/down newsletter endpoint should never hold up
      // that hand-off. Errors are swallowed on purpose.
      if (marketingOptIn && form.customer_email) {
        trackNewsletterSignup("checkout");
        fetch("/api/newsletter/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: form.customer_email,
            source: "checkout",
          }),
          keepalive: true,
        }).catch(() => {});
      }

      window.location.href = paymentUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה לא צפויה");
      setSubmitting(false);
    }
  }

  if (items.length === 0 && !submitting) {
    return null;
  }

  return (
    <>
      <Header />
      <main
        className="flex-1"
        style={{ maxWidth: "72rem", margin: "0 auto", padding: "2rem 1rem", width: "100%" }}
      >
        <h1 className="text-2xl font-bold mb-6" style={{ fontFamily: "var(--font-syne)" }}>
          תשלום
        </h1>

        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 md:grid-cols-[1.35fr_1fr] gap-8 md:gap-12 items-start"
        >
          {/* Order summary — explicit col-start-2 so it lands on the
             visual LEFT in RTL regardless of DOM/source order. */}
          <aside className="md:col-start-2 md:row-start-1 md:sticky md:top-4 self-start md:border-r md:pr-8" style={{ borderColor: "#ECECEC" }}>
            <div className="space-y-5">
              <div className="space-y-4">
                {items.map(({ product }) => (
                  // Default RTL flex — first child lands on the visual
                  // RIGHT, last child on the visual LEFT. So we author:
                  // [thumb] [title] [price]  →  thumb-right, price-left.
                  <div
                    key={product.id}
                    className="flex items-center gap-3 text-sm"
                  >
                    <div
                      className="w-14 h-16 rounded-md overflow-hidden flex-shrink-0 bg-[#F5F5F5] border relative"
                      style={{ borderColor: "#ECECEC" }}
                    >
                      {product.images?.[0] && (
                        <Image
                          src={product.images[0]}
                          alt={product.title_he}
                          fill
                          className="object-cover"
                          sizes="56px"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 text-right">
                      <p className="line-clamp-2 leading-snug font-medium">
                        {product.title_he}
                      </p>
                      {product.size && (
                        <p className="text-xs mt-0.5" style={{ color: "#6B6B6B" }}>
                          מידה: {product.size}
                        </p>
                      )}
                    </div>
                    {/* Force LTR on the price so ₪ renders on the LEFT of
                       the number instead of being reordered by the RTL
                       bidi algorithm. */}
                    <span
                      className="flex-shrink-0 font-medium tabular-nums"
                      dir="ltr"
                    >
                      {fmt(product.price)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Discount code row. Server-side validation lives in
                 /api/coupons/validate; the checkout API re-runs it before
                 talking to Sumit so a tampered client can't force a price. */}
              <div
                className="pt-4 border-t space-y-2"
                style={{ borderColor: "#ECECEC" }}
              >
                {appliedCoupon ? (
                  <div
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border"
                    style={{ borderColor: "#DDDDDD", backgroundColor: "#F5F5F5" }}
                  >
                    <span className="text-sm">
                      קוד הנחה: <span className="font-mono" dir="ltr">{appliedCoupon}</span>
                    </span>
                    <button
                      type="button"
                      onClick={removeDiscount}
                      className="text-xs underline"
                      style={{ color: "#6B6B6B" }}
                    >
                      הסרה
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="קוד הנחה או גיפטקארד"
                      aria-label="קוד הנחה או גיפטקארד"
                      className="input-field flex-1"
                      value={discountCode}
                      onChange={(e) => {
                        setDiscountCode(e.target.value);
                        if (discountMessage) setDiscountMessage("");
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          applyDiscount();
                        }
                      }}
                      disabled={applyingDiscount}
                    />
                    <button
                      type="button"
                      onClick={applyDiscount}
                      disabled={applyingDiscount}
                      className="px-5 rounded-lg border text-sm font-medium hover:opacity-90 disabled:opacity-60"
                      style={{
                        borderColor: "#DDDDDD",
                        backgroundColor: "#F0F0F0",
                        color: "#333333",
                      }}
                    >
                      {applyingDiscount ? "..." : "החל"}
                    </button>
                  </div>
                )}
                {discountMessage && (
                  <p className="text-xs" style={{ color: "#000000" }}>
                    {discountMessage}
                  </p>
                )}
              </div>

              <div className="pt-4 border-t space-y-3 text-sm" style={{ borderColor: "#ECECEC" }}>
                <div className="flex justify-between">
                  <span style={{ color: "#333333" }}>
                    סכום ביניים ·{" "}
                    {items.length === 1
                      ? "פריט 1"
                      : `${items.length} פריטים`}
                  </span>
                  <span className="tabular-nums" dir="ltr">
                    {fmt(subtotal)}
                  </span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between">
                    <span style={{ color: "#333333" }}>הנחה</span>
                    <span
                      className="tabular-nums"
                      dir="ltr"
                      style={{ color: "#5A6B4A" }}
                    >
                      −{fmt(discountAmount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center">
                  <span
                    className="flex items-center gap-1.5"
                    style={{ color: "#333333" }}
                  >
                    {deliveryMethod === "pickup" ? "איסוף עצמי" : "משלוח"}
                    <button
                      type="button"
                      onClick={() => setShowShippingInfo((v) => !v)}
                      aria-label="מידע על משלוח"
                      aria-expanded={showShippingInfo}
                      aria-controls="shipping-info-panel"
                      className="inline-flex w-4 h-4 rounded-full border items-center justify-center text-[10px] cursor-pointer hover:border-black hover:text-black transition-colors"
                      style={{ borderColor: "#BBBBBB", color: "#888888", backgroundColor: "transparent" }}
                    >
                      ?
                    </button>
                  </span>
                  {deliveryMethod === "pickup" ? (
                    <span style={{ color: "#666666" }}>חינם</span>
                  ) : (
                    <span className="tabular-nums" dir="ltr">
                      {fmt(SHIPPING_COST)}
                    </span>
                  )}
                </div>
                {showShippingInfo && (
                  <div
                    id="shipping-info-panel"
                    className="text-xs rounded-md p-3 border"
                    style={{
                      backgroundColor: "#FAFAFA",
                      borderColor: "#ECECEC",
                      color: "#555555",
                    }}
                  >
                    {deliveryMethod === "pickup"
                      ? "איסוף עצמי מפתח תקווה בתיאום מראש בוואטסאפ. אין עלות משלוח."
                      : (
                        <>
                          משלוח עד הבית לכל רחבי הארץ, 5-7 ימי עסקים. העלות אחידה — {fmt(SHIPPING_COST)} להזמנה.
                        </>
                      )}
                  </div>
                )}
                <div
                  className="flex justify-between items-baseline font-bold text-base pt-3 border-t"
                  style={{ borderColor: "#ECECEC" }}
                >
                  <span>סך הכל</span>
                  <span className="flex items-baseline gap-2" dir="ltr">
                    <span className="tabular-nums">{fmt(finalTotal)}</span>
                    <span
                      className="text-xs font-normal"
                      style={{ color: "#6B6B6B" }}
                    >
                      ILS
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </aside>

          {/* Form — explicit col-start-1 so it lands on the visual
             RIGHT in RTL and takes the wider 1.35fr track. */}
          <div className="space-y-8 md:col-start-1 md:row-start-1">
            {/* Contact */}
            <Section title="פרטי יצירת קשר">
              <input
                type="text"
                required
                value={form.customer_name}
                onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                className="input-field"
                placeholder="שם מלא"
                aria-label="שם מלא"
              />

              <input
                type="tel"
                required
                inputMode="tel"
                autoComplete="tel"
                value={form.customer_phone}
                onChange={(e) => setForm({ ...form, customer_phone: e.target.value })}
                className="input-field"
                placeholder="טלפון נייד"
                aria-label="טלפון נייד"
                dir="rtl"
                maxLength={14}
                pattern="^\s*(?:\+?972|0)\s*5\d(?:[\s-]?\d){7}\s*$"
                title="מספר נייד ישראלי, למשל 0501234567"
              />

              <input
                type="email"
                value={form.customer_email}
                onChange={(e) => setForm({ ...form, customer_email: e.target.value })}
                className="input-field"
                placeholder="אימייל"
                aria-label="אימייל"
              />

              <Checkbox
                checked={marketingOptIn}
                onChange={setMarketingOptIn}
                label="שלחו לי מיילים עם הטבות ועדכונים"
              />
            </Section>

            {/* Delivery method — moved ABOVE the shipping-address section
               because self-pickup hides that section entirely, and the
               customer should decide which flow they're in before being
               asked for an address. */}
            <Section title="דרך משלוח">
              <RadioGroup>
                <RadioRow
                  checked={deliveryMethod === "ship"}
                  onChange={() => setDeliveryMethod("ship")}
                  label="משלוח עד הבית"
                  sub="3-5 ימי עסקים"
                  right={
                    <span className="text-sm font-medium tabular-nums">
                      {fmt(SHIPPING_COST)}
                    </span>
                  }
                />
                <div className="border-t" style={{ borderColor: "#ECECEC" }} />
                <RadioRow
                  checked={deliveryMethod === "pickup"}
                  onChange={() => setDeliveryMethod("pickup")}
                  label="איסוף עצמי"
                  sub="תיאום מראש בוואטסאפ · פתח תקווה"
                  right={
                    <span className="text-sm font-medium" style={{ color: "#666666" }}>
                      חינם
                    </span>
                  }
                />
              </RadioGroup>
            </Section>

            {/* Shipping address — hidden when the customer picks up the
               order themselves. We also drop the `required` attributes so
               the browser doesn't block submit on invisible inputs. */}
            {deliveryMethod === "ship" && (
              <Section title="כתובת למשלוח">
                <div className="grid grid-cols-[1fr_auto_auto] gap-3">
                  <input
                    type="text"
                    required
                    value={form.street}
                    onChange={(e) => setForm({ ...form, street: e.target.value })}
                    className="input-field"
                    placeholder="רחוב"
                    aria-label="רחוב"
                  />
                  <input
                    type="text"
                    required
                    value={form.house_number}
                    onChange={(e) => setForm({ ...form, house_number: e.target.value })}
                    className="input-field"
                    style={{ width: "5.5rem" }}
                    placeholder="מס׳ בית"
                    aria-label="מספר בית"
                  />
                  <input
                    type="text"
                    value={form.apartment ?? ""}
                    onChange={(e) => setForm({ ...form, apartment: e.target.value })}
                    className="input-field"
                    style={{ width: "5.5rem" }}
                    placeholder="דירה"
                    aria-label="דירה"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="input-field"
                    placeholder="עיר"
                    aria-label="עיר"
                  />
                  <input
                    type="text"
                    value={form.postal_code}
                    onChange={(e) => setForm({ ...form, postal_code: e.target.value })}
                    className="input-field"
                    placeholder="מיקוד"
                    aria-label="מיקוד"
                  />
                </div>

                <Checkbox
                  checked={saveInfo}
                  onChange={setSaveInfo}
                  label="שמרו את המידע להזמנה הבאה"
                />
              </Section>
            )}

            {/* Payment */}
            <Section title="תשלום">
              <p className="text-xs -mt-1" style={{ color: "#6B6B6B" }}>
                כל העסקאות מאובטחות ומוצפנות.
              </p>
              <RadioGroup>
                <RadioRow
                  checked
                  readOnly
                  label="כרטיס אשראי"
                  icon={<PaymentBadges />}
                />
                <div
                  className="px-4 py-3 text-xs text-center border-t"
                  style={{ backgroundColor: "#FFFFFF", color: "#666666", borderColor: "#ECECEC" }}
                >
                  תועברו לדף תשלום מאובטח של SUMIT להשלמת הרכישה.
                </div>
              </RadioGroup>
            </Section>

            {/* Billing address. When the customer chose self-pickup there
               is no shipping address to mirror, so the "זהה לכתובת המשלוח"
               option is hidden and the billing form is rendered inline
               without a radio group — the customer simply types the
               receipt address. */}
            <Section title="כתובת לחיוב">
              <RadioGroup>
                {deliveryMethod === "ship" && (
                  <>
                    <RadioRow
                      checked={billingSame}
                      onChange={() => setBillingSame(true)}
                      label="זהה לכתובת המשלוח"
                    />
                    <div className="border-t" style={{ borderColor: "#ECECEC" }} />
                    <RadioRow
                      checked={!billingSame}
                      onChange={() => setBillingSame(false)}
                      label="השתמשו בכתובת אחרת לחיוב"
                    />
                  </>
                )}
                {/* Separate billing address form — appears inside the
                   radio group card when "אחרת לחיוב" is selected, so
                   the visual grouping matches the shipping section. */}
                {!billingSame && (
                  <div
                    className="px-4 py-4 space-y-3 border-t"
                    style={{ borderColor: "#ECECEC", backgroundColor: "#FFFFFF" }}
                  >
                    <input
                      type="text"
                      required={!billingSame}
                      value={form.billing_street ?? ""}
                      onChange={(e) =>
                        setForm({ ...form, billing_street: e.target.value })
                      }
                      className="input-field"
                      placeholder="כתובת לחיוב (רחוב ומספר)"
                      aria-label="כתובת לחיוב"
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="text"
                        required={!billingSame}
                        value={form.billing_city ?? ""}
                        onChange={(e) =>
                          setForm({ ...form, billing_city: e.target.value })
                        }
                        className="input-field"
                        placeholder="עיר"
                        aria-label="עיר לחיוב"
                      />
                      <input
                        type="text"
                        value={form.billing_postal_code ?? ""}
                        onChange={(e) =>
                          setForm({ ...form, billing_postal_code: e.target.value })
                        }
                        className="input-field"
                        placeholder="מיקוד"
                        aria-label="מיקוד לחיוב"
                      />
                    </div>
                  </div>
                )}
              </RadioGroup>
            </Section>

            {error && <p className="text-sm text-black">{error}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-4 font-semibold text-sm rounded-lg transition-opacity hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
            >
              {submitting ? "מעבירים לתשלום..." : "שלמו עכשיו"}
            </button>
          </div>
        </form>
      </main>
      <Footer />

      <style jsx global>{`
        .input-field {
          width: 100%;
          padding: 14px 16px;
          border: 1px solid #DDDDDD;
          border-radius: 8px;
          background: #FFFFFF;
          font-size: 14px;
          outline: none;
          transition: border-color 0.15s, box-shadow 0.15s;
          direction: rtl;
          color: #000000;
        }
        .input-field::placeholder {
          color: #9A9A9A;
          opacity: 1;
        }
        .input-field:focus {
          border-color: #000000;
          box-shadow: 0 0 0 2px #000000;
        }
        .input-field:focus-visible {
          border-color: #000000;
          box-shadow: 0 0 0 2px #000000;
        }
      `}</style>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-semibold text-base" style={{ fontFamily: "var(--font-syne)" }}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Checkbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 accent-black"
      />
      <span>{label}</span>
    </label>
  );
}

function RadioGroup({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="rounded-lg overflow-hidden border"
      style={{ borderColor: "#DDDDDD" }}
    >
      {children}
    </div>
  );
}

function RadioRow({
  checked,
  onChange,
  readOnly,
  label,
  sub,
  right,
  icon,
}: {
  checked: boolean;
  onChange?: () => void;
  readOnly?: boolean;
  label: string;
  sub?: string;
  right?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={readOnly ? undefined : onChange}
      className="w-full flex items-center gap-3 px-4 py-4 text-right transition-colors"
      style={{
        backgroundColor: "#FFFFFF",
        cursor: readOnly ? "default" : "pointer",
      }}
    >
      <span
        className="w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center flex-shrink-0"
        style={{ borderColor: checked ? "#000000" : "#BBBBBB" }}
      >
        {checked && (
          <span
            className="w-[9px] h-[9px] rounded-full"
            style={{ backgroundColor: "#000000" }}
          />
        )}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {sub && <p className="text-xs mt-0.5" style={{ color: "#6B6B6B" }}>{sub}</p>}
      </div>
      {right && <div className="flex-shrink-0">{right}</div>}
      {icon && <div className="flex-shrink-0">{icon}</div>}
    </button>
  );
}

function PaymentBadges() {
  return (
    <div className="flex items-center gap-1.5" dir="ltr">
      <span
        className="px-1.5 py-[3px] text-[10px] font-bold rounded text-white tracking-tight"
        style={{ backgroundColor: "#1A1F71" }}
      >
        VISA
      </span>
      <span
        className="px-1.5 py-[3px] text-[10px] font-bold rounded text-white tracking-tight"
        style={{
          background: "linear-gradient(90deg, #EB001B 0%, #EB001B 50%, #F79E1B 50%, #F79E1B 100%)",
        }}
      >
        MC
      </span>
    </div>
  );
}
