"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { CATEGORIES, COLORS, SIZES, STYLE_ERAS, subcategoriesFor } from "@/lib/utils";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";
import type { Product } from "@/lib/types";

interface Props {
  product: Product;
}

export default function EditProductForm({ product }: Props) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const [newImageFile, setNewImageFile] = useState<File | null>(null);
  const [newImagePreview, setNewImagePreview] = useState<string>("");

  // DB stores price in agorot — form edits in shekels.
  // Everything is plain strings so the <input>/<select> onChange handlers type-check cleanly.
  const [form, setForm] = useState<Record<string, string>>({
    title_he: product.title_he ?? "",
    title_en: product.title_en ?? "",
    description_he: product.description_he ?? "",
    price: (product.price / 100).toString(),
    category: product.category ?? "",
    subcategory: product.subcategory ?? "",
    size: product.size ?? "",
    color_primary: product.color_primary ?? "",
    brand: product.brand ?? "",
    material: product.material ?? "",
    gender: product.gender ?? "women",
    style_era: product.style_era ?? "",
    condition: product.condition ?? "A",
    condition_notes: product.condition_notes ?? "",
    storage_location: product.storage_location ?? "",
    status: product.status ?? "available",
  });

  function handleImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setNewImageFile(file);
    setNewImagePreview(URL.createObjectURL(file));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");

    const formData = new FormData();
    Object.entries(form).forEach(([k, v]) => formData.append(k, v));
    if (newImageFile) formData.append("image", newImageFile);

    try {
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        headers: { ...ADMIN_CSRF_FETCH_HEADERS },
        body: formData,
      });
      if (!res.ok) throw new Error("שגיאה בעדכון מוצר");
      router.push("/admin/products");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה");
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!confirm("למחוק את המוצר? פעולה זו לא ניתנת לביטול.")) return;
    setDeleting(true);
    setError("");

    try {
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: "DELETE",
        headers: { ...ADMIN_CSRF_FETCH_HEADERS },
      });
      if (!res.ok) throw new Error("שגיאה במחיקת מוצר");
      router.push("/admin/products");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה");
      setDeleting(false);
    }
  }

  const currentImage = newImagePreview || product.images?.[0];

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
          עריכת מוצר
        </h1>
        <Link
          href="/admin/products"
          className="text-sm"
          style={{ color: "#6B6B6B" }}
        >
          ← חזרה לרשימה
        </Link>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="flex gap-4 items-start">
          {currentImage && (
            <div className="relative w-24 h-32 rounded-lg overflow-hidden flex-shrink-0 bg-[#F5F5F5]">
              <Image src={currentImage} alt="product" fill className="object-cover" />
            </div>
          )}
          <div className="flex-1 space-y-2">
            <label
              className="inline-block px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer border"
              style={{ borderColor: "#ECECEC", backgroundColor: "#FAFAFA" }}
            >
              {newImageFile ? "תמונה חדשה נבחרה" : "החלף תמונה"}
              <input
                type="file"
                accept="image/*"
                onChange={handleImageChange}
                className="hidden"
              />
            </label>
            {newImageFile && (
              <p className="text-xs" style={{ color: "#6B6B6B" }}>
                התמונה החדשה תוסף בראש גלריית המוצר
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <FormField label="שם עברית *">
            <input
              type="text"
              required
              value={form.title_he}
              onChange={(e) => setForm({ ...form, title_he: e.target.value })}
              className="input-field"
            />
          </FormField>

          <FormField label="שם אנגלית">
            <input
              type="text"
              value={form.title_en}
              onChange={(e) => setForm({ ...form, title_en: e.target.value })}
              className="input-field"
              dir="ltr"
            />
          </FormField>

          <FormField label="תיאור">
            <textarea
              rows={3}
              value={form.description_he}
              onChange={(e) => setForm({ ...form, description_he: e.target.value })}
              className="input-field"
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="מחיר (₪) *">
              <input
                type="number"
                required
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className="input-field"
                dir="ltr"
              />
            </FormField>

            <FormField label="סטטוס">
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="input-field"
              >
                <option value="available">זמין</option>
                <option value="reserved">שמור</option>
                <option value="sold">נמכר</option>
                <option value="unlisted">מוסתר</option>
              </select>
            </FormField>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="מידה">
              <select
                value={form.size}
                onChange={(e) => setForm({ ...form, size: e.target.value })}
                className="input-field"
              >
                <option value="">בחר</option>
                {SIZES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </FormField>

            <FormField label="צבע">
              <div className="flex flex-wrap gap-2 py-1">
                {COLORS.map((c) => {
                  const active = form.color_primary === c.value;
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setForm({ ...form, color_primary: c.value })}
                      title={c.label}
                      aria-label={c.label}
                      aria-pressed={active}
                      className="w-7 h-7 rounded-full transition-transform hover:scale-110"
                      style={{
                        background: c.hex,
                        border: `2px solid ${active ? "#000000" : "#ECECEC"}`,
                        boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)",
                        cursor: "pointer",
                      }}
                    />
                  );
                })}
              </div>
            </FormField>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="קטגוריה *">
              <select
                required
                value={form.category}
                onChange={(e) =>
                  setForm({ ...form, category: e.target.value, subcategory: "" })
                }
                className="input-field"
              >
                <option value="">בחר</option>
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </FormField>

            <FormField label="תת-קטגוריה">
              <select
                value={form.subcategory}
                onChange={(e) => setForm({ ...form, subcategory: e.target.value })}
                disabled={!form.category}
                className="input-field"
              >
                <option value="">
                  {form.category ? "בחר" : "בחרו קטגוריה תחילה"}
                </option>
                {subcategoriesFor(form.gender, form.category).map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </FormField>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="תקופה">
              <select
                value={form.style_era}
                onChange={(e) => setForm({ ...form, style_era: e.target.value })}
                className="input-field"
              >
                <option value="">בחר</option>
                {STYLE_ERAS.map((e) => (
                  <option key={e.value} value={e.value}>{e.label}</option>
                ))}
              </select>
            </FormField>
            <div />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="מגדר">
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="input-field"
              >
                <option value="women">נשים</option>
                <option value="men">גברים</option>
              </select>
            </FormField>

            <FormField label="מצב">
              <select
                value={form.condition}
                onChange={(e) => setForm({ ...form, condition: e.target.value })}
                className="input-field"
              >
                <option value="A">Grade A</option>
                <option value="B">Grade B</option>
              </select>
            </FormField>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="מותג">
              <input
                type="text"
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                className="input-field"
              />
            </FormField>

            <FormField label="חומר">
              <input
                type="text"
                value={form.material}
                onChange={(e) => setForm({ ...form, material: e.target.value })}
                className="input-field"
                placeholder="100% כותנה"
              />
            </FormField>
          </div>

          <FormField label="מיקום במחסן">
            <input
              type="text"
              value={form.storage_location}
              onChange={(e) => setForm({ ...form, storage_location: e.target.value })}
              className="input-field"
              placeholder="A3"
              dir="ltr"
            />
          </FormField>

          {form.condition === "B" && (
            <FormField label="הערות מצב">
              <input
                type="text"
                value={form.condition_notes}
                onChange={(e) => setForm({ ...form, condition_notes: e.target.value })}
                className="input-field"
              />
            </FormField>
          )}
        </div>

        {error && <p className="text-sm text-black">{error}</p>}

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={submitting || deleting}
            className="flex-1 py-4 font-semibold text-sm rounded-lg transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
          >
            {submitting ? "שומר..." : "שמירת שינויים"}
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={submitting || deleting}
            className="px-5 py-4 text-sm font-semibold rounded-lg border transition-colors hover:bg-[#FAFAFA] disabled:opacity-60"
            style={{ borderColor: "#ECECEC", color: "#000000", cursor: "pointer" }}
          >
            {deleting ? "מוחק..." : "מחיקה"}
          </button>
        </div>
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
