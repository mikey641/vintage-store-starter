"use client";

import { useState } from "react";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";
import type { Coupon, CouponDiscountType } from "@/lib/types";

interface Props {
  initialCoupons: Coupon[];
}

interface NewCouponForm {
  code: string;
  discount_type: CouponDiscountType;
  // We accept human-friendly values in the form (percent as 1-100, fixed
  // as whole shekels) and convert to the integer storage shape on submit.
  discount_value: string;
  active: boolean;
  expires_at: string; // yyyy-mm-dd or ""
  max_uses: string;
  min_subtotal: string; // shekels
  notes: string;
}

const EMPTY_FORM: NewCouponForm = {
  code: "",
  discount_type: "percent",
  discount_value: "",
  active: true,
  expires_at: "",
  max_uses: "",
  min_subtotal: "",
  notes: "",
};

function formatShekels(agorot: number): string {
  return `₪${(agorot / 100).toLocaleString("he-IL", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function formatDiscount(c: Coupon): string {
  if (c.discount_type === "percent") return `${c.discount_value}%`;
  if (c.discount_type === "free_shipping") return "משלוח חינם";
  return formatShekels(c.discount_value);
}

export default function CouponsTable({ initialCoupons }: Props) {
  const [coupons, setCoupons] = useState<Coupon[]>(initialCoupons);
  const [form, setForm] = useState<NewCouponForm>(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateError("");

    const value = Number(form.discount_value);
    if (!form.code.trim()) {
      setCreateError("יש למלא קוד");
      return;
    }
    if (form.discount_type !== "free_shipping" && !Number.isFinite(value)) {
      setCreateError("יש למלא ערך הנחה");
      return;
    }

    // Form takes shekels for fixed-amount + min_subtotal; storage is agorot.
    // free_shipping is stored as 0 — the DB check constraint enforces it.
    const discount_value =
      form.discount_type === "free_shipping"
        ? 0
        : form.discount_type === "percent"
          ? Math.round(value)
          : Math.round(value * 100);
    const min_subtotal = form.min_subtotal.trim()
      ? Math.round(Number(form.min_subtotal) * 100)
      : null;
    const max_uses = form.max_uses.trim() ? Number(form.max_uses) : null;
    const expires_at = form.expires_at
      ? new Date(form.expires_at + "T23:59:59").toISOString()
      : null;

    setCreating(true);
    const res = await fetch("/api/admin/coupons", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...ADMIN_CSRF_FETCH_HEADERS,
      },
      body: JSON.stringify({
        code: form.code,
        discount_type: form.discount_type,
        discount_value,
        active: form.active,
        expires_at,
        max_uses,
        min_subtotal,
        notes: form.notes.trim() || null,
      }),
    });
    setCreating(false);

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setCreateError(body.error ?? "שגיאה ביצירת קופון");
      return;
    }

    const { coupon } = (await res.json()) as { coupon: Coupon };
    setCoupons((cur) => [coupon, ...cur]);
    setForm(EMPTY_FORM);
  }

  async function toggleActive(c: Coupon) {
    const next = !c.active;
    setCoupons((cur) =>
      cur.map((x) => (x.id === c.id ? { ...x, active: next } : x))
    );
    const res = await fetch(`/api/admin/coupons/${c.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...ADMIN_CSRF_FETCH_HEADERS,
      },
      body: JSON.stringify({ active: next }),
    });
    if (!res.ok) {
      // Roll back the optimistic toggle.
      setCoupons((cur) =>
        cur.map((x) => (x.id === c.id ? { ...x, active: c.active } : x))
      );
    }
  }

  async function deleteCoupon(c: Coupon) {
    if (!confirm(`למחוק את ${c.code}?`)) return;
    const prev = coupons;
    setCoupons((cur) => cur.filter((x) => x.id !== c.id));
    const res = await fetch(`/api/admin/coupons/${c.id}`, {
      method: "DELETE",
      headers: ADMIN_CSRF_FETCH_HEADERS,
    });
    if (!res.ok) setCoupons(prev);
  }

  return (
    <div className="space-y-6">
      {/* Create form */}
      <form
        onSubmit={handleCreate}
        className="rounded-xl p-5 grid gap-3"
        style={{ backgroundColor: "#FAFAFA" }}
      >
        <h2 className="font-semibold text-sm uppercase tracking-wide">
          קופון חדש
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Field label="קוד">
            <input
              type="text"
              value={form.code}
              onChange={(e) =>
                setForm({ ...form, code: e.target.value.toUpperCase() })
              }
              className="admin-input"
              placeholder="WELCOME10"
              required
              dir="ltr"
            />
          </Field>

          <Field label="סוג הנחה">
            <select
              value={form.discount_type}
              onChange={(e) =>
                setForm({
                  ...form,
                  discount_type: e.target.value as CouponDiscountType,
                })
              }
              className="admin-input"
            >
              <option value="percent">אחוז (%)</option>
              <option value="fixed_amount">סכום קבוע (₪)</option>
              <option value="free_shipping">משלוח חינם</option>
            </select>
          </Field>

          {form.discount_type === "free_shipping" ? (
            <Field label="ערך">
              <div
                className="text-sm h-10 px-2 flex items-center"
                style={{ color: "#6B6B6B" }}
              >
                ההנחה מכסה את עלות המשלוח
              </div>
            </Field>
          ) : (
            <Field
              label={form.discount_type === "percent" ? "אחוז" : "סכום בשקלים"}
            >
              <input
                type="number"
                value={form.discount_value}
                onChange={(e) =>
                  setForm({ ...form, discount_value: e.target.value })
                }
                className="admin-input"
                min={1}
                max={form.discount_type === "percent" ? 100 : undefined}
                step={form.discount_type === "percent" ? 1 : "0.01"}
                required
              />
            </Field>
          )}

          <Field label="פעיל">
            <label className="flex items-center gap-2 text-sm h-10 px-2">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) =>
                  setForm({ ...form, active: e.target.checked })
                }
                className="w-4 h-4 accent-black"
              />
              <span>{form.active ? "כן" : "לא"}</span>
            </label>
          </Field>

          <Field label="תוקף עד (לא חובה)">
            <input
              type="date"
              value={form.expires_at}
              onChange={(e) =>
                setForm({ ...form, expires_at: e.target.value })
              }
              className="admin-input"
            />
          </Field>

          <Field label="מקסימום שימושים (לא חובה)">
            <input
              type="number"
              value={form.max_uses}
              onChange={(e) =>
                setForm({ ...form, max_uses: e.target.value })
              }
              className="admin-input"
              min={1}
              step={1}
              placeholder="ללא הגבלה"
            />
          </Field>

          <Field label="סכום הזמנה מינימלי בשקלים (לא חובה)">
            <input
              type="number"
              value={form.min_subtotal}
              onChange={(e) =>
                setForm({ ...form, min_subtotal: e.target.value })
              }
              className="admin-input"
              min={0}
              step="0.01"
              placeholder="ללא"
            />
          </Field>
        </div>

        <Field label="הערות (פנימיות)">
          <input
            type="text"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            className="admin-input"
            placeholder="קמפיין X, מקור מסויים, וכו׳"
          />
        </Field>

        {createError && (
          <p className="text-sm" style={{ color: "#B00000" }}>
            {createError}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="px-5 py-2 rounded-lg text-sm font-semibold disabled:opacity-60"
            style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
          >
            {creating ? "..." : "הוספה"}
          </button>
        </div>
      </form>

      {/* List */}
      {coupons.length === 0 ? (
        <div
          className="rounded-xl p-10 text-center text-sm"
          style={{ backgroundColor: "#FAFAFA", color: "#6B6B6B" }}
        >
          אין קופונים עדיין
        </div>
      ) : (
        <div
          className="rounded-xl overflow-x-auto"
          style={{ backgroundColor: "#FAFAFA" }}
        >
          <table className="w-full text-sm min-w-[800px]">
            <thead>
              <tr className="border-b" style={{ borderColor: "#ECECEC" }}>
                {[
                  "קוד",
                  "הנחה",
                  "מינ׳ הזמנה",
                  "שימושים",
                  "תוקף",
                  "סטטוס",
                  "הערות",
                  "פעולות",
                ].map((h, i) => (
                  <th
                    key={i}
                    className="text-right p-3 font-medium"
                    style={{ color: "#6B6B6B" }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {coupons.map((c) => {
                const expired =
                  c.expires_at && new Date(c.expires_at).getTime() < Date.now();
                const exhausted =
                  c.max_uses != null && c.times_used >= c.max_uses;
                return (
                  <tr
                    key={c.id}
                    className="border-b"
                    style={{ borderColor: "#ECECEC" }}
                  >
                    <td className="p-3 font-mono" dir="ltr">
                      {c.code}
                    </td>
                    <td className="p-3 tabular-nums">{formatDiscount(c)}</td>
                    <td className="p-3 tabular-nums">
                      {c.min_subtotal != null
                        ? formatShekels(c.min_subtotal)
                        : "—"}
                    </td>
                    <td className="p-3 tabular-nums">
                      {c.times_used}
                      {c.max_uses != null ? ` / ${c.max_uses}` : ""}
                    </td>
                    <td className="p-3 text-xs" style={{ color: "#6B6B6B" }}>
                      {c.expires_at
                        ? new Date(c.expires_at).toLocaleDateString("he-IL")
                        : "ללא"}
                    </td>
                    <td className="p-3">
                      <span
                        className="px-2 py-0.5 rounded-full text-xs"
                        style={{
                          backgroundColor:
                            !c.active || expired || exhausted
                              ? "#6B6B6B22"
                              : "#5A6B4A22",
                          color:
                            !c.active || expired || exhausted
                              ? "#6B6B6B"
                              : "#5A6B4A",
                        }}
                      >
                        {!c.active
                          ? "כבוי"
                          : expired
                            ? "פג תוקף"
                            : exhausted
                              ? "נוצל"
                              : "פעיל"}
                      </span>
                    </td>
                    <td className="p-3 text-xs" style={{ color: "#6B6B6B" }}>
                      {c.notes || "—"}
                    </td>
                    <td className="p-3">
                      <div className="flex gap-2 justify-end">
                        <button
                          onClick={() => toggleActive(c)}
                          className="text-xs px-3 py-1.5 rounded border hover:bg-black hover:text-white"
                          style={{ borderColor: "#ECECEC" }}
                        >
                          {c.active ? "כיבוי" : "הפעלה"}
                        </button>
                        <button
                          onClick={() => deleteCoupon(c)}
                          className="text-xs px-3 py-1.5 rounded border hover:bg-black hover:text-white"
                          style={{ borderColor: "#ECECEC" }}
                        >
                          מחיקה
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <style jsx global>{`
        .admin-input {
          width: 100%;
          padding: 8px 12px;
          border: 1px solid #DDDDDD;
          border-radius: 6px;
          background: #FFFFFF;
          font-size: 14px;
          outline: none;
          height: 40px;
        }
        .admin-input:focus {
          border-color: #000000;
        }
      `}</style>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span style={{ color: "#6B6B6B" }}>{label}</span>
      {children}
    </label>
  );
}
