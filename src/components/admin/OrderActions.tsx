"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";
import type { Order } from "@/lib/types";

const NEXT_STATUS: Record<string, string> = {
  new: "packing",
  packing: "shipped",
  shipped: "delivered",
};

const NEXT_LABEL: Record<string, string> = {
  new: "→ באריזה",
  packing: "→ נשלחה",
  shipped: "→ נמסרה",
};

export default function OrderActions({ order }: { order: Order }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Manual-tracking fallback. Shown when admin needs to bypass the
  // LionWheel auto-create (e.g. LionWheel already has a task for this
  // order, or LionWheel is down). Setting tracking_number directly
  // causes the next "→ נשלחה" click to skip the LionWheel call (the
  // PATCH route checks `alreadyHasTracking`).
  const [manualOpen, setManualOpen] = useState(false);
  const [manualTracking, setManualTracking] = useState("");
  const [manualCourier, setManualCourier] = useState("LionWheel");
  const [manualSubmitting, setManualSubmitting] = useState(false);

  async function advance() {
    const next = NEXT_STATUS[order.fulfillment_status];
    if (!next) return;
    setLoading(true);
    setError(null);
    const res = await fetch(`/api/admin/orders/${order.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...ADMIN_CSRF_FETCH_HEADERS,
      },
      body: JSON.stringify({ fulfillment_status: next }),
    });
    if (!res.ok) {
      const body = await res
        .json()
        .catch(() => ({ error: "שגיאה לא ידועה" }));
      const baseMsg = body.error ?? "שגיאה בעדכון הזמנה";
      const fullMsg = body.detail ? `${baseMsg}\n\n${body.detail}` : baseMsg;
      setError(fullMsg);
      // On any LionWheel failure, auto-expand the manual-tracking form
      // so admin can recover without an extra click.
      if (body.kind === "lionwheel_duplicate" || body.kind === "lionwheel_error") {
        setManualOpen(true);
      }
      setLoading(false);
      return;
    }
    router.refresh();
    setLoading(false);
  }

  async function submitManualTracking() {
    if (!manualTracking.trim()) return;
    setManualSubmitting(true);
    setError(null);
    const res = await fetch(`/api/admin/orders/${order.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...ADMIN_CSRF_FETCH_HEADERS,
      },
      body: JSON.stringify({
        tracking_number: manualTracking.trim(),
        courier: manualCourier.trim() || "LionWheel",
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: "שגיאה" }));
      setError(body.error ?? "שגיאה בשמירת מספר מעקב");
      setManualSubmitting(false);
      return;
    }
    setManualOpen(false);
    setManualTracking("");
    router.refresh();
    setManualSubmitting(false);
  }

  const nextLabel = NEXT_LABEL[order.fulfillment_status];

  // Can't ship an order you weren't paid for. The button is hidden until
  // the payment goes through (server also enforces this).
  if (order.payment_status !== "paid") {
    return (
      <span className="text-xs" style={{ color: "#6B6B6B" }}>
        —
      </span>
    );
  }

  if (!nextLabel) return null;

  const showManualEntry =
    order.fulfillment_status === "packing" && !order.tracking_number;

  return (
    <div className="flex flex-col gap-1.5 items-end">
      <button
        onClick={advance}
        disabled={loading}
        className="text-xs px-3 py-1.5 rounded border transition-colors hover:bg-[#000000] hover:text-white hover:border-[#000000] disabled:opacity-50"
        style={{ borderColor: "#ECECEC", cursor: "pointer" }}
      >
        {loading ? "..." : nextLabel}
      </button>

      {showManualEntry && !manualOpen && (
        <button
          type="button"
          onClick={() => setManualOpen(true)}
          className="text-[11px] underline"
          style={{ color: "#6B6B6B" }}
        >
          מעקב ידני
        </button>
      )}

      {showManualEntry && manualOpen && (
        <div
          className="flex flex-col gap-1.5 items-stretch w-[16rem] p-2 rounded border"
          style={{ borderColor: "#ECECEC", backgroundColor: "#FAFAFA" }}
        >
          <input
            type="text"
            value={manualTracking}
            onChange={(e) => setManualTracking(e.target.value)}
            placeholder="קישור / מספר מעקב"
            className="text-xs px-2 py-1.5 rounded border"
            style={{ borderColor: "#DDDDDD", backgroundColor: "#FFFFFF" }}
            dir="ltr"
          />
          <input
            type="text"
            value={manualCourier}
            onChange={(e) => setManualCourier(e.target.value)}
            placeholder="חברת שילוח"
            className="text-xs px-2 py-1.5 rounded border"
            style={{ borderColor: "#DDDDDD", backgroundColor: "#FFFFFF" }}
          />
          <div className="flex gap-1.5 justify-end">
            <button
              type="button"
              onClick={() => {
                setManualOpen(false);
                setManualTracking("");
              }}
              disabled={manualSubmitting}
              className="text-xs px-2 py-1 rounded border"
              style={{ borderColor: "#ECECEC" }}
            >
              ביטול
            </button>
            <button
              type="button"
              onClick={submitManualTracking}
              disabled={manualSubmitting || !manualTracking.trim()}
              className="text-xs px-3 py-1 rounded disabled:opacity-50"
              style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
            >
              {manualSubmitting ? "..." : "שמור"}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p
          className="text-xs text-right max-w-[20rem] whitespace-pre-wrap break-words"
          style={{ color: "#B00000" }}
        >
          {error}
        </p>
      )}
    </div>
  );
}
