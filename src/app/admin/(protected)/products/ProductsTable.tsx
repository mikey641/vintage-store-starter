"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { CATEGORIES, formatPrice, subcategoriesFor } from "@/lib/utils";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";
import { deriveSizeBucket, SIZE_BUCKETS } from "@/lib/sizeBucket";
import {
  CUT_OPTIONS,
  RISE_OPTIONS,
  TEE_TYPE_OPTIONS,
  hasCut,
  hasTeeType,
} from "@/lib/garmentAttrs";
import type { Product } from "@/lib/types";

const STATUS_LABELS: Record<string, string> = {
  available: "זמין",
  sold: "נמכר",
  reserved: "שמור",
  unlisted: "מוסתר",
};

const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.value, c.label])
);

// PATCH /api/admin/products/:id requires title_he + price. To support a
// single-field inline edit we replay all existing values and only replace
// the fields the caller touched.
function buildFormData(p: Product, patch: Partial<Product>) {
  const fd = new FormData();
  const merged = { ...p, ...patch };
  fd.append("title_he", merged.title_he ?? "");
  fd.append("title_en", merged.title_en ?? "");
  fd.append("description_he", merged.description_he ?? "");
  fd.append("price", (merged.price / 100).toString());
  fd.append("category", merged.category ?? "");
  fd.append("subcategory", merged.subcategory ?? "");
  fd.append("size", merged.size ?? "");
  fd.append("size_bucket", merged.size_bucket ?? "");
  fd.append("size_estimated", merged.size_estimated ? "true" : "false");
  fd.append("cut", merged.cut ?? "");
  fd.append("rise", merged.rise ?? "");
  fd.append("tee_type", merged.tee_type ?? "");
  fd.append("color_primary", merged.color_primary ?? "");
  fd.append("brand", merged.brand ?? "");
  fd.append("material", merged.material ?? "");
  fd.append("gender", merged.gender ?? "women");
  fd.append("style_era", merged.style_era ?? "");
  fd.append("condition", merged.condition ?? "A");
  fd.append("condition_notes", merged.condition_notes ?? "");
  fd.append("storage_location", merged.storage_location ?? "");
  fd.append("status", merged.status ?? "available");
  return fd;
}

export default function ProductsTable({
  initialProducts,
}: {
  initialProducts: Product[];
}) {
  const [products, setProducts] = useState(initialProducts);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  // Product ids currently regenerating a FashAI model photo (slow —
  // disable the button + show progress while in flight).
  const [regening, setRegening] = useState<Set<string>>(new Set());

  async function saveField(id: string, patch: Partial<Product>) {
    const before = products.find((p) => p.id === id);
    if (!before) return;
    // Optimistic update
    setProducts((cur) => cur.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    const res = await fetch(`/api/admin/products/${id}`, {
      method: "PATCH",
      headers: { ...ADMIN_CSRF_FETCH_HEADERS },
      body: buildFormData(before, patch),
    });
    if (!res.ok) {
      // Rollback on failure
      setProducts((cur) => cur.map((p) => (p.id === id ? before : p)));
    }
  }

  // Undo a bad background removal: swap images back to the
  // original_images snapshot and re-flag bg_removed=false.
  async function restoreOriginal(id: string) {
    const before = products.find((p) => p.id === id);
    const originals = before?.original_images;
    if (!originals || originals.length === 0) return;
    if (
      !confirm(
        "לשחזר את התמונות המקוריות (לפני הסרת הרקע)? הפריט יסומן שוב „רקע לא הוסר”."
      )
    )
      return;
    const res = await fetch(`/api/admin/products/${id}/restore-original`, {
      method: "POST",
      headers: { ...ADMIN_CSRF_FETCH_HEADERS },
    });
    if (res.ok) {
      setProducts((cur) =>
        cur.map((p) =>
          p.id === id
            ? { ...p, images: originals, bg_removed: false }
            : p
        )
      );
    } else {
      alert("השחזור נכשל");
    }
  }

  // Re-run FashAI for this product (replaces the model photo in place).
  // Slow (~30-90s) — FashAI generation + poll happens server-side.
  async function regenerateModel(id: string) {
    if (regening.has(id)) return;
    if (!confirm("ליצור תמונת מודל מחדש דרך FashAI? (צורך קרדיט)")) return;
    setRegening((s) => new Set(s).add(id));
    try {
      const res = await fetch(
        `/api/admin/products/${id}/tryon?force=1`,
        { method: "POST", headers: { ...ADMIN_CSRF_FETCH_HEADERS } }
      );
      const b = await res.json().catch(() => ({}));
      if (res.ok && b.ok && Array.isArray(b.images)) {
        setProducts((cur) =>
          cur.map((p) => (p.id === id ? { ...p, images: b.images } : p))
        );
      } else {
        alert(b.error ?? b.reason ?? "יצירת המודל נכשלה");
      }
    } catch {
      alert("יצירת המודל נכשלה");
    } finally {
      setRegening((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  }

  return (
    <>
      <div className="rounded-xl overflow-x-auto" style={{ backgroundColor: "#FAFAFA" }}>
        <table className="w-full text-sm min-w-[800px]">
          <thead>
            <tr className="border-b" style={{ borderColor: "#ECECEC" }}>
              {["תמונה", "שם", "מחיר", "מידה", "קטגוריה", "תת־קטגוריה", "מיקום", "סטטוס", "פעולות"].map((h) => (
                <th key={h} className="text-right p-3 font-medium" style={{ color: "#6B6B6B" }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr
                key={p.id}
                className="border-b last:border-0 hover:bg-[#F5F5F5]"
                style={{ borderColor: "#ECECEC" }}
              >
                <td className="p-3">
                  {p.images && p.images.length > 0 ? (
                    <div className="flex flex-wrap gap-1 max-w-[150px]">
                      {p.images.map((src, i) => (
                        <button
                          key={`${src}-${i}`}
                          type="button"
                          onClick={() =>
                            setLightbox({ src, alt: p.title_he })
                          }
                          className="relative block w-12 h-16 rounded overflow-hidden bg-[#F5F5F5] transition-transform hover:scale-[1.04]"
                          style={{ border: "none", cursor: "zoom-in", padding: 0 }}
                          aria-label={`הצג תמונה ${i + 1} מתוך ${p.images!.length}`}
                          title={
                            src.split("/").pop()?.startsWith("ai-")
                              ? "תמונת מודל (FashAI)"
                              : `תמונה ${i + 1}`
                          }
                        >
                          <Image
                            src={src}
                            alt={`${p.title_he} ${i + 1}`}
                            fill
                            className="object-cover"
                            sizes="48px"
                          />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="w-12 h-16 rounded bg-[#F5F5F5]" />
                  )}
                </td>
                <td className="p-3 max-w-[200px]">
                  <EditableText
                    value={p.title_he}
                    onSave={(v) => saveField(p.id, { title_he: v })}
                    className="font-medium line-clamp-2"
                  />
                  {p.brand && (
                    <p className="text-xs" style={{ color: "#6B6B6B" }}>
                      {p.brand}
                    </p>
                  )}
                  {p.bg_removed === false && (
                    <span
                      className="inline-block mt-1 px-1.5 py-0.5 text-[10px] rounded"
                      style={{ backgroundColor: "#FBE9E7", color: "#B00000" }}
                      title="הרץ scripts/fix-hanger-images.ts כדי להסיר רקע"
                    >
                      רקע לא הוסר
                    </span>
                  )}
                </td>
                <td className="p-3">
                  <EditablePrice
                    priceAgorot={p.price}
                    onSave={(shekels) =>
                      saveField(p.id, { price: Math.round(shekels * 100) })
                    }
                  />
                </td>
                <td className="p-3">
                  {/* Verbatim vintage size is free text ("W28 L34",
                      "6 S/C") — a fixed dropdown can't represent it.
                      Editing it re-derives the filter bucket. */}
                  <EditableText
                    value={p.size ?? ""}
                    onSave={(v) =>
                      saveField(p.id, {
                        size: v || undefined,
                        size_bucket:
                          deriveSizeBucket(v, p.category, p.subcategory) ||
                          undefined,
                        // A hand-typed real size is no longer an estimate.
                        ...(v ? { size_estimated: false } : {}),
                      })
                    }
                  />
                  {/* Filter bucket — auto-derived from the size above,
                      but overridable here for ambiguous tags. */}
                  <div
                    className="flex items-center gap-1 text-[10px] mt-0.5"
                    style={{ color: "#6B6B6B" }}
                  >
                    <span>סינון:</span>
                    <InlineSelect
                      value={p.size_bucket ?? ""}
                      options={[
                        { value: "", label: "—" },
                        ...SIZE_BUCKETS.map((b) => ({ value: b, label: b })),
                      ]}
                      onChange={(v) =>
                        saveField(p.id, { size_bucket: v || undefined })
                      }
                    />
                  </div>
                  {hasCut(p.category, p.subcategory) && (
                    <div
                      className="flex flex-wrap items-center gap-1 text-[10px] mt-0.5"
                      style={{ color: "#6B6B6B" }}
                    >
                      <span>גזרה:</span>
                      <InlineSelect
                        value={p.cut ?? ""}
                        options={[
                          { value: "", label: "—" },
                          ...CUT_OPTIONS.map((o) => ({ value: o, label: o })),
                        ]}
                        onChange={(v) =>
                          saveField(p.id, { cut: v || undefined })
                        }
                      />
                      <span>מותן:</span>
                      <InlineSelect
                        value={p.rise ?? ""}
                        options={[
                          { value: "", label: "—" },
                          ...RISE_OPTIONS.map((o) => ({ value: o, label: o })),
                        ]}
                        onChange={(v) =>
                          saveField(p.id, { rise: v || undefined })
                        }
                      />
                    </div>
                  )}
                  {hasTeeType(p.category, p.subcategory) && (
                    <div
                      className="flex items-center gap-1 text-[10px] mt-0.5"
                      style={{ color: "#6B6B6B" }}
                    >
                      <span>סוג:</span>
                      <InlineSelect
                        value={p.tee_type ?? ""}
                        options={[
                          { value: "", label: "—" },
                          ...TEE_TYPE_OPTIONS.map((o) => ({
                            value: o,
                            label: o,
                          })),
                        ]}
                        onChange={(v) =>
                          saveField(p.id, { tee_type: v || undefined })
                        }
                      />
                    </div>
                  )}
                </td>
                <td className="p-3">
                  <InlineSelect
                    value={p.category ?? ""}
                    options={CATEGORIES.map((c) => ({ value: c.value, label: c.label }))}
                    onChange={(v) => {
                      // Changing category can invalidate the current
                      // subcategory (e.g. "tshirt" isn't valid under
                      // "bottom"). Clear it if it's no longer in the
                      // new category's subcategory list.
                      const newSubs = subcategoriesFor(p.gender ?? "women", v);
                      const keepSub =
                        p.subcategory &&
                        newSubs.some((s) => s.value === p.subcategory);
                      saveField(p.id, {
                        category: v,
                        subcategory: keepSub ? p.subcategory : undefined,
                      });
                    }}
                  />
                </td>
                <td className="p-3">
                  <SubcategorySelect
                    product={p}
                    onChange={(v) =>
                      saveField(p.id, { subcategory: v || undefined })
                    }
                  />
                </td>
                <td className="p-3 font-mono text-xs">
                  <EditableText
                    value={p.storage_location ?? ""}
                    placeholder="—"
                    onSave={(v) => saveField(p.id, { storage_location: v || undefined })}
                    ltr
                  />
                </td>
                <td className="p-3">
                  <span
                    className="px-2 py-0.5 rounded-full text-xs"
                    style={{
                      backgroundColor: p.status === "available" ? "#5A6B4A22" : "#6B6B6B22",
                      color: p.status === "available" ? "#5A6B4A" : "#6B6B6B",
                    }}
                  >
                    {STATUS_LABELS[p.status]}
                  </span>
                </td>
                <td className="p-3">
                  <Link
                    href={`/admin/products/${p.id}`}
                    className="text-xs hover:text-[#000000]"
                    style={{ color: "#6B6B6B" }}
                  >
                    עריכה
                  </Link>
                  {p.original_images && p.original_images.length > 0 && (
                    <button
                      onClick={() => restoreOriginal(p.id)}
                      className="block mt-1 text-xs hover:underline"
                      style={{ color: "#B00000", cursor: "pointer" }}
                      title="החזר לתמונות שלפני הסרת הרקע"
                    >
                      שחזר מקור
                    </button>
                  )}
                  <button
                    onClick={() => regenerateModel(p.id)}
                    disabled={regening.has(p.id)}
                    className="block mt-1 text-xs hover:underline disabled:opacity-50"
                    style={{ color: "#5A6B4A", cursor: "pointer" }}
                    title="צור תמונת מודל מחדש דרך FashAI (צורך קרדיט)"
                  >
                    {regening.has(p.id) ? "יוצר מודל…" : "צור מודל מחדש"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {lightbox && <Lightbox src={lightbox.src} alt={lightbox.alt} onClose={() => setLightbox(null)} />}
    </>
  );
}

// Rendered text that swaps to an input on double-click. Enter/blur saves,
// Escape cancels. Used for title and storage location.
function EditableText({
  value,
  placeholder = "",
  onSave,
  className = "",
  ltr = false,
}: {
  value: string;
  placeholder?: string;
  onSave: (v: string) => void;
  className?: string;
  ltr?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  function commit() {
    setEditing(false);
    if (draft !== value) onSave(draft.trim());
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        className="w-full px-1 py-0.5 text-sm border rounded"
        style={{ borderColor: "#000000", backgroundColor: "#FFFFFF", direction: ltr ? "ltr" : "rtl" }}
      />
    );
  }

  return (
    <span
      onDoubleClick={() => setEditing(true)}
      className={`${className} cursor-text block`}
      title="לחצו פעמיים לעריכה"
      style={{ direction: ltr ? "ltr" : undefined }}
    >
      {value || <span style={{ color: "#6B6B6B" }}>{placeholder}</span>}
    </span>
  );
}

function EditablePrice({
  priceAgorot,
  onSave,
}: {
  priceAgorot: number;
  onSave: (shekels: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState((priceAgorot / 100).toString());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  useEffect(() => {
    setDraft((priceAgorot / 100).toString());
  }, [priceAgorot]);

  function commit() {
    setEditing(false);
    const n = parseFloat(draft);
    if (!Number.isFinite(n) || n < 0) {
      setDraft((priceAgorot / 100).toString());
      return;
    }
    if (Math.round(n * 100) !== priceAgorot) onSave(n);
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="number"
        min="0"
        step="1"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            setDraft((priceAgorot / 100).toString());
            setEditing(false);
          }
        }}
        className="w-20 px-1 py-0.5 text-sm border rounded"
        style={{ borderColor: "#000000", backgroundColor: "#FFFFFF", direction: "ltr" }}
      />
    );
  }

  return (
    <span
      onDoubleClick={() => setEditing(true)}
      className="cursor-text"
      title="לחצו פעמיים לעריכה"
    >
      {formatPrice(priceAgorot)}
    </span>
  );
}

// Always-visible dropdown for size/category — no double-click step.
function InlineSelect({
  value,
  options,
  onChange,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="text-sm bg-transparent"
      style={{
        border: "1px solid transparent",
        borderRadius: 6,
        padding: "2px 4px",
        cursor: "pointer",
      }}
      onFocus={(e) => (e.currentTarget.style.borderColor = "#ECECEC")}
      onBlur={(e) => (e.currentTarget.style.borderColor = "transparent")}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

// Subcategory options depend on (gender, category). We show an em dash
// when no category is set or the chosen category has no subcategories —
// nothing to pick from. Unknown stored subcategories (e.g. a legacy
// value no longer in the taxonomy) are still rendered so we don't
// silently lose data on save.
function SubcategorySelect({
  product,
  onChange,
}: {
  product: Product;
  onChange: (v: string) => void;
}) {
  const gender = product.gender ?? "women";
  const category = product.category ?? "";
  const options = subcategoriesFor(gender, category);

  if (!category || options.length === 0) {
    return <span style={{ color: "#6B6B6B" }}>—</span>;
  }

  const current = product.subcategory ?? "";
  const hasCurrent = options.some((o) => o.value === current);

  return (
    <InlineSelect
      value={current}
      options={[
        { value: "", label: "—" },
        ...options.map((o) => ({ value: o.value, label: o.label })),
        // Preserve a legacy/unknown value so saving from this row
        // doesn't accidentally blank it.
        ...(!hasCurrent && current
          ? [{ value: current, label: `${current} (לא בתקציר)` }]
          : []),
      ]}
      onChange={onChange}
    />
  );
}

function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center p-8"
      style={{ backgroundColor: "rgba(0,0,0,0.75)", cursor: "zoom-out" }}
      role="dialog"
      aria-label="תצוגה מוגדלת"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative rounded-lg overflow-hidden bg-white"
        style={{ width: "min(400px, 90vw)", height: "min(520px, 80vh)", cursor: "default" }}
      >
        <Image src={src} alt={alt} fill className="object-contain" sizes="400px" />
        <button
          type="button"
          onClick={onClose}
          className="absolute top-2 left-2 w-8 h-8 rounded-full text-lg font-bold flex items-center justify-center"
          style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer", border: "none" }}
          aria-label="סגור"
        >
          ×
        </button>
      </div>
    </div>
  );
}
