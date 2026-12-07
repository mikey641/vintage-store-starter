"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";
import { formatAgorot } from "@/lib/utils";
import type {
  Order,
  OrderRefund,
  Product,
  RefundMode,
  ShippingAddress,
  PickupAddress,
} from "@/lib/types";

function isPickupAddr(
  addr: ShippingAddress | PickupAddress
): addr is PickupAddress {
  return (addr as PickupAddress).delivery_method === "pickup";
}

interface Props {
  order: Order;
  productsById: Record<string, Product>;
  alreadyRefunded: number;
  onClose: () => void;
  /** Optional: called after a successful refund so the parent can
   *  update its local state without a full page reload. */
  onSuccess?: (refund: OrderRefund) => void;
}

const MODES: { value: RefundMode; label: string; desc: string }[] = [
  {
    value: "full",
    label: "החזר מלא",
    desc: "זיכוי על מלוא הסכום שנותר להחזר",
  },
  {
    value: "items",
    label: "פריטים ספציפיים",
    desc: "בחר אילו פריטים להחזיר וסמן האם הם חוזרים למלאי",
  },
  {
    value: "amount",
    label: "סכום מותאם",
    desc: "החזר חלקי בסכום חופשי (למשל כפיצוי על פגם)",
  },
];

export default function RefundModal({
  order,
  productsById,
  alreadyRefunded,
  onClose,
  onSuccess,
}: Props) {
  const router = useRouter();
  const remaining = order.total - alreadyRefunded;

  const [mode, setMode] = useState<RefundMode>("full");
  const [itemIds, setItemIds] = useState<Set<string>>(
    () => new Set(order.items ?? [])
  );
  const [returnToStock, setReturnToStock] = useState<Set<string>>(new Set());
  const [refundShipping, setRefundShipping] = useState(order.shipping_cost > 0);
  const [amountInput, setAmountInput] = useState(""); // shekels
  const [reason, setReason] = useState("");
  const [createReturn, setCreateReturn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Return pickup only makes sense for shipped orders with a physical
  // address — pickup orders have no address to collect from, and a
  // pure 'amount' refund isn't tied to returnable goods.
  const isPickupOrder = isPickupAddr(order.shipping_address);
  const canReturn = !isPickupOrder && mode !== "amount";

  const items = useMemo(
    () =>
      (order.items ?? [])
        .map((id) => productsById[id])
        .filter((p): p is Product => Boolean(p)),
    [order.items, productsById]
  );

  // Live preview of the refund amount based on the current selections.
  const previewAmount = useMemo(() => {
    if (mode === "full") return remaining;
    if (mode === "items") {
      const sum =
        items
          .filter((p) => itemIds.has(p.id))
          .reduce((s, p) => s + (p.price ?? 0), 0) +
        (refundShipping ? order.shipping_cost : 0);
      return sum;
    }
    if (mode === "amount") {
      const v = Number(amountInput);
      if (!Number.isFinite(v) || v <= 0) return 0;
      return Math.round(v * 100);
    }
    return 0;
  }, [
    mode,
    items,
    itemIds,
    refundShipping,
    order.shipping_cost,
    amountInput,
    remaining,
  ]);

  const overRefunded = previewAmount > remaining;

  function toggleItem(id: string) {
    setItemIds((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    // If you uncheck the item, also clear return-to-stock for it.
    setReturnToStock((cur) => {
      if (!cur.has(id)) return cur;
      const next = new Set(cur);
      next.delete(id);
      return next;
    });
  }

  function toggleReturn(id: string) {
    setReturnToStock((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit() {
    setError(null);
    if (previewAmount <= 0) {
      setError("יש לבחור סכום זיכוי תקין");
      return;
    }
    if (overRefunded) {
      setError("הסכום עולה על היתרה לזיכוי");
      return;
    }

    setSubmitting(true);
    const body: Record<string, unknown> = {
      mode,
      reason: reason.trim() || undefined,
      // Refund the customer's card automatically via the Sumit
      // CreditGuy gateway (TransactionType=51). Verified end-to-end.
      call_sumit: true,
      create_return_shipment: canReturn && createReturn,
    };
    if (mode === "items") {
      body.item_ids = [...itemIds];
      body.return_to_stock = [...returnToStock];
      body.refund_shipping = refundShipping;
    }
    if (mode === "full") {
      // For 'full', let admin decide which items came back even though
      // the API treats every order item as refunded by amount.
      body.return_to_stock = [...returnToStock];
    }
    if (mode === "amount") {
      body.amount = previewAmount;
    }

    const res = await fetch(`/api/admin/orders/${order.id}/refund`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...ADMIN_CSRF_FETCH_HEADERS,
      },
      body: JSON.stringify(body),
    });
    setSubmitting(false);

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      // Surface Sumit's raw rejection (data.detail) too — the Hebrew
      // prose alone is useless for debugging a credit-note failure.
      const base = data.error ?? "שגיאה ביצירת זיכוי";
      setError(data.detail ? `${base}\n\n${data.detail}` : base);
      return;
    }

    const data = (await res.json()) as {
      refund: OrderRefund;
      return_warning?: string | null;
    };
    // The refund itself succeeded; surface a non-fatal return-shipment
    // problem rather than swallowing it. Admin closes the modal manually.
    if (data.return_warning) {
      setError(`הזיכוי בוצע, אך: ${data.return_warning}`);
      onSuccess?.(data.refund);
      router.refresh();
      return;
    }
    onSuccess?.(data.refund);
    router.refresh();
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto"
        style={{ backgroundColor: "#FFFFFF" }}
      >
        <div
          className="p-5 border-b flex items-center justify-between"
          style={{ borderColor: "#ECECEC" }}
        >
          <div>
            <h2
              className="text-lg font-bold"
              style={{ fontFamily: "var(--font-syne)" }}
            >
              זיכוי הזמנה #{order.order_number}
            </h2>
            <p className="text-xs mt-1" style={{ color: "#6B6B6B" }}>
              סכום ההזמנה: {formatAgorot(order.total)} ·{" "}
              כבר זוכה: {formatAgorot(alreadyRefunded)} ·{" "}
              יתרה לזיכוי: <span className="font-semibold">{formatAgorot(remaining)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגור"
            className="text-xl p-1"
            style={{ color: "#6B6B6B" }}
          >
            ×
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Mode selector */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => setMode(m.value)}
                className="text-right p-3 rounded-lg border"
                style={{
                  borderColor: mode === m.value ? "#000000" : "#ECECEC",
                  backgroundColor: mode === m.value ? "#000000" : "#FFFFFF",
                  color: mode === m.value ? "#FFFFFF" : "#000000",
                }}
              >
                <p className="font-semibold text-sm">{m.label}</p>
                <p
                  className="text-xs mt-1"
                  style={{ color: mode === m.value ? "#DDDDDD" : "#6B6B6B" }}
                >
                  {m.desc}
                </p>
              </button>
            ))}
          </div>

          {/* Items grid — visible in 'full' and 'items' modes so admin
             can mark which items physically came back. */}
          {(mode === "full" || mode === "items") && items.length > 0 && (
            <div
              className="rounded-lg border p-3 space-y-2"
              style={{ borderColor: "#ECECEC" }}
            >
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "#6B6B6B" }}>
                {mode === "items" ? "בחר פריטים לזיכוי" : "פריטים בהזמנה"}
              </p>
              {items.map((p) => {
                const selected = mode === "items" ? itemIds.has(p.id) : true;
                const returning = returnToStock.has(p.id);
                return (
                  <div
                    key={p.id}
                    className="flex items-center gap-3 p-2 rounded"
                    style={{
                      backgroundColor: selected ? "#FAFAFA" : "transparent",
                      opacity: selected ? 1 : 0.5,
                    }}
                  >
                    {mode === "items" && (
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleItem(p.id)}
                        className="w-4 h-4 accent-black"
                      />
                    )}
                    <span className="flex-1 text-sm">{p.title_he}</span>
                    <span className="text-xs tabular-nums" style={{ color: "#6B6B6B" }}>
                      {formatAgorot(p.price)}
                    </span>
                    <label className="flex items-center gap-1.5 text-xs cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={returning}
                        disabled={!selected}
                        onChange={() => toggleReturn(p.id)}
                        className="w-3.5 h-3.5 accent-black"
                      />
                      חזר למלאי
                    </label>
                  </div>
                );
              })}
              {mode === "items" && order.shipping_cost > 0 && (
                <label className="flex items-center gap-2 p-2 text-sm cursor-pointer select-none border-t mt-2" style={{ borderColor: "#ECECEC" }}>
                  <input
                    type="checkbox"
                    checked={refundShipping}
                    onChange={(e) => setRefundShipping(e.target.checked)}
                    className="w-4 h-4 accent-black"
                  />
                  <span>החזר משלוח ({formatAgorot(order.shipping_cost)})</span>
                </label>
              )}
            </div>
          )}

          {/* Custom amount */}
          {mode === "amount" && (
            <div>
              <label className="block text-xs mb-1" style={{ color: "#6B6B6B" }}>
                סכום זיכוי בשקלים
              </label>
              <input
                type="number"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                min={0}
                step="0.01"
                className="w-full px-3 py-2 rounded-lg border text-base"
                style={{ borderColor: "#DDDDDD" }}
                placeholder="0.00"
              />
            </div>
          )}

          {/* Reason */}
          <div>
            <label className="block text-xs mb-1" style={{ color: "#6B6B6B" }}>
              סיבה / הערה (אופציונלי, יישלח לחשבונית הזיכוי)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border text-sm"
              style={{ borderColor: "#DDDDDD" }}
              placeholder="לדוגמה: פריט פגום, לקוח ביטל..."
            />
          </div>

          {/* Card refund is automatic via the Sumit clearing gateway. */}
          <div
            className="text-xs leading-relaxed p-3 rounded-lg"
            style={{ backgroundColor: "#EAF5EA", color: "#2F5A2F" }}
          >
            <strong>החזר כספי לכרטיס:</strong> מתבצע אוטומטית דרך Sumit
            בעת אישור הזיכוי. אם הסליקה תיכשל — הזיכוי לא יירשם ותוצג
            הודעת שגיאה, כך שלא ייווצר זיכוי ללא החזר בפועל.
          </div>

          {/* Return-shipment toggle — books a LionWheel pickup from the
             customer back to the store. Hidden for pickup orders (no
             address) and for pure 'amount' refunds (no returnable goods). */}
          {canReturn && (
            <label
              className="flex items-start gap-2 text-sm cursor-pointer select-none p-3 rounded-lg"
              style={{ backgroundColor: "#FAFAFA" }}
            >
              <input
                type="checkbox"
                checked={createReturn}
                onChange={(e) => setCreateReturn(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-black"
              />
              <span>
                צור משלוח החזרה (איסוף מהלקוח)
                <span
                  className="block text-xs mt-0.5"
                  style={{ color: "#6B6B6B" }}
                >
                  נהג של LionWheel יאסוף את הפריט מכתובת הלקוח ויחזיר אותו לכתובת האיסוף שלך.
                </span>
              </span>
            </label>
          )}

          {/* Preview */}
          <div
            className="rounded-lg p-3 flex items-center justify-between"
            style={{
              backgroundColor: overRefunded ? "#B0000022" : "#5A6B4A22",
              color: overRefunded ? "#B00000" : "#5A6B4A",
            }}
          >
            <span className="text-sm font-medium">סכום הזיכוי</span>
            <span className="text-lg font-bold tabular-nums">
              {formatAgorot(previewAmount)}
            </span>
          </div>

          {error && (
            <p
              className="text-sm whitespace-pre-wrap break-words"
              style={{ color: "#B00000" }}
            >
              {error}
            </p>
          )}
        </div>

        <div
          className="p-4 border-t flex justify-end gap-2"
          style={{ borderColor: "#ECECEC" }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-lg text-sm border"
            style={{ borderColor: "#ECECEC" }}
          >
            ביטול
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={submitting || previewAmount <= 0 || overRefunded}
            className="px-5 py-2 rounded-lg text-sm font-semibold disabled:opacity-50"
            style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
          >
            {submitting ? "..." : "אישור זיכוי"}
          </button>
        </div>
      </div>
    </div>
  );
}
