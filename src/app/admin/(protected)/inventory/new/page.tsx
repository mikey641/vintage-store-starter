"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";

export default function NewInventoryBatchPage() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    source: "italy",
    supplier: "",
    date_received: new Date().toISOString().slice(0, 10),
    total_kg: "",
    total_pieces: "",
    total_cost: "",
    shipping_cost: "",
    customs_cost: "",
    notes: "",
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");

    try {
      const res = await fetch("/api/admin/inventory", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...ADMIN_CSRF_FETCH_HEADERS,
        },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error("שגיאה בשמירת משלוח");
      router.push("/admin/inventory");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה");
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
          משלוח מלאי חדש
        </h1>
        <Link href="/admin/inventory" className="text-sm" style={{ color: "#6B6B6B" }}>
          ← חזרה לרשימה
        </Link>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          <FormField label="מקור *">
            <select
              required
              value={form.source}
              onChange={(e) => setForm({ ...form, source: e.target.value })}
              className="input-field"
            >
              <option value="italy">איטליה</option>
              <option value="thailand">תאילנד</option>
              <option value="local">מקומי</option>
            </select>
          </FormField>

          <FormField label="ספק">
            <input
              type="text"
              value={form.supplier}
              onChange={(e) => setForm({ ...form, supplier: e.target.value })}
              className="input-field"
            />
          </FormField>
        </div>

        <FormField label="תאריך קבלה">
          <input
            type="date"
            value={form.date_received}
            onChange={(e) => setForm({ ...form, date_received: e.target.value })}
            className="input-field"
            dir="ltr"
          />
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="משקל (ק״ג)">
            <input
              type="number"
              step="0.1"
              min="0"
              value={form.total_kg}
              onChange={(e) => setForm({ ...form, total_kg: e.target.value })}
              className="input-field"
              dir="ltr"
            />
          </FormField>

          <FormField label="כמות פריטים">
            <input
              type="number"
              min="0"
              value={form.total_pieces}
              onChange={(e) => setForm({ ...form, total_pieces: e.target.value })}
              className="input-field"
              dir="ltr"
            />
          </FormField>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <FormField label="עלות סחורה (₪)">
            <input
              type="number"
              step="0.01"
              min="0"
              value={form.total_cost}
              onChange={(e) => setForm({ ...form, total_cost: e.target.value })}
              className="input-field"
              dir="ltr"
            />
          </FormField>

          <FormField label="עלות משלוח (₪)">
            <input
              type="number"
              step="0.01"
              min="0"
              value={form.shipping_cost}
              onChange={(e) => setForm({ ...form, shipping_cost: e.target.value })}
              className="input-field"
              dir="ltr"
            />
          </FormField>

          <FormField label="עלות מכס (₪)">
            <input
              type="number"
              step="0.01"
              min="0"
              value={form.customs_cost}
              onChange={(e) => setForm({ ...form, customs_cost: e.target.value })}
              className="input-field"
              dir="ltr"
            />
          </FormField>
        </div>

        <FormField label="הערות">
          <textarea
            rows={3}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            className="input-field"
          />
        </FormField>

        {error && <p className="text-sm text-black">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-4 font-semibold text-sm rounded-lg transition-opacity hover:opacity-90 disabled:opacity-60"
          style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
        >
          {submitting ? "שומר..." : "שמירת משלוח"}
        </button>
      </form>

      <style jsx global>{`
        .input-field {
          width: 100%;
          padding: 10px 14px;
          border: 1px solid #ECECEC;
          border-radius: 8px;
          background: #FAFAFA;
          font-size: 14px;
          outline: none;
          transition: border-color 0.2s;
          direction: rtl;
        }
        .input-field:focus {
          border-color: #000000;
          box-shadow: 0 0 0 2px #000000;
        }
      `}</style>
    </div>
  );
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="block text-sm font-medium">{label}</label>
      {children}
    </div>
  );
}
