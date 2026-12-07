"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { CATEGORIES, SIZES, STYLE_ERAS, slugify, subcategoriesFor } from "@/lib/utils";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";
import type { AICategorization, AISizeTagResult } from "@/lib/types";

export default function NewProductPage() {
  const router = useRouter();
  const [step, setStep] = useState<"upload" | "review" | "details">("upload");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>("");
  const [aiResult, setAiResult] = useState<AICategorization | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const [sizeTagFile, setSizeTagFile] = useState<File | null>(null);
  const [sizeTagPreview, setSizeTagPreview] = useState<string>("");
  const [sizeTagResult, setSizeTagResult] = useState<AISizeTagResult | null>(null);
  const [sizeTagAnalyzing, setSizeTagAnalyzing] = useState(false);
  const [sizeTagError, setSizeTagError] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // FashAI try-on: keep the original flat-lay (`imageFile`) as the product
  // photo by default, but stash the generated model shot here so the admin
  // can preview before opting in.
  const [generatingModel, setGeneratingModel] = useState(false);
  const [modelError, setModelError] = useState("");
  const [generatedFile, setGeneratedFile] = useState<File | null>(null);
  const [generatedPreview, setGeneratedPreview] = useState<string>("");

  const [form, setForm] = useState({
    title_he: "",
    title_en: "",
    price: "100",
    category: "",
    subcategory: "",
    size: "",
    color_primary: "",
    brand: "",
    material: "",
    gender: "women",
    style_era: "",
    condition: "A",
    condition_notes: "",
    storage_location: "",
  });

  const sizeNeedsAttention =
    sizeTagResult !== null &&
    (sizeTagResult.confidence === "low" || sizeTagResult.normalized_size === "UNKNOWN");

  function handleImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  }

  async function analyzeImage() {
    if (!imageFile) return;
    setAnalyzing(true);
    setError("");

    const formData = new FormData();
    formData.append("image", imageFile);

    try {
      const res = await fetch("/api/admin/categorize", {
        method: "POST",
        headers: { ...ADMIN_CSRF_FETCH_HEADERS },
        body: formData,
      });
      if (!res.ok) throw new Error("שגיאה בניתוח תמונה");
      const data = await res.json();
      setAiResult(data);
      setForm((f) => ({
        ...f,
        title_he: data.suggested_title_he ?? f.title_he,
        title_en: data.suggested_title_en ?? f.title_en,
        category: data.garment_type ?? f.category,
        subcategory: data.subcategory ?? f.subcategory,
        color_primary: data.color_primary ?? f.color_primary,
        brand: data.brand_visible ?? f.brand,
        gender: data.gender ?? f.gender,
        style_era: data.style_era ?? f.style_era,
        condition_notes: data.condition_notes ?? f.condition_notes,
      }));
      setStep("review");
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה");
    } finally {
      setAnalyzing(false);
    }
  }

  function handleSizeTagChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSizeTagFile(file);
    setSizeTagPreview(URL.createObjectURL(file));
    setSizeTagResult(null);
    setSizeTagError("");
    analyzeSizeTag(file);
  }

  async function analyzeSizeTag(file: File) {
    setSizeTagAnalyzing(true);
    setSizeTagError("");

    const fd = new FormData();
    fd.append("image", file);

    try {
      const res = await fetch("/api/admin/analyze-size-tag", {
        method: "POST",
        headers: { ...ADMIN_CSRF_FETCH_HEADERS },
        body: fd,
      });
      if (!res.ok) throw new Error("שגיאה בקריאת תגית מידה");
      const data: AISizeTagResult = await res.json();
      setSizeTagResult(data);

      setForm((f) => ({
        ...f,
        size:
          data.normalized_size && data.normalized_size !== "UNKNOWN"
            ? data.normalized_size
            : f.size,
        brand: f.brand || data.brand || "",
        material: f.material || data.material || "",
      }));
    } catch (err) {
      setSizeTagError(err instanceof Error ? err.message : "שגיאה");
    } finally {
      setSizeTagAnalyzing(false);
    }
  }

  async function generateModelImage() {
    if (!imageFile || !form.category) return;
    setGeneratingModel(true);
    setModelError("");

    const fd = new FormData();
    fd.append("image", imageFile);
    fd.append("category", form.category);
    fd.append("gender", form.gender);

    try {
      const res = await fetch("/api/admin/products/generate-model", {
        method: "POST",
        headers: { ...ADMIN_CSRF_FETCH_HEADERS },
        body: fd,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}) as { error?: string });
        throw new Error(data.error ?? "שגיאה ביצירת תמונת מודל");
      }
      // Server inlines the image as a data URI to dodge FashAI's CORS-
      // less CDN. fetch() resolves data: URIs locally without crossing
      // origins, so we can convert it straight to a Blob.
      const { image } = (await res.json()) as { image: string };
      const imgRes = await fetch(image);
      if (!imgRes.ok) throw new Error("שגיאה בהורדת התמונה");
      const blob = await imgRes.blob();
      const file = new File([blob], `model-${Date.now()}.jpg`, {
        type: blob.type || "image/jpeg",
      });
      // Free the previous preview URL before replacing it.
      if (generatedPreview) URL.revokeObjectURL(generatedPreview);
      setGeneratedFile(file);
      setGeneratedPreview(URL.createObjectURL(file));
    } catch (e) {
      setModelError(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setGeneratingModel(false);
    }
  }

  function discardGenerated() {
    if (generatedPreview) URL.revokeObjectURL(generatedPreview);
    setGeneratedFile(null);
    setGeneratedPreview("");
    setModelError("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!imageFile) return;
    setSubmitting(true);
    setError("");

    // When the admin generated an AI try-on photo, it becomes the
    // primary (images[0]) and the flat-lay/hanger shot the admin
    // uploaded becomes the secondary (images[1]). When there's no
    // AI image, the original is the only photo.
    const formData = new FormData();
    if (generatedFile) {
      formData.append("image_main", generatedFile);
      formData.append("image_alt", imageFile);
    } else {
      formData.append("image_main", imageFile);
    }
    Object.entries(form).forEach(([k, v]) => formData.append(k, v));
    formData.append("slug", slugify(form.title_he || form.title_en));

    try {
      const res = await fetch("/api/admin/products", {
        method: "POST",
        headers: { ...ADMIN_CSRF_FETCH_HEADERS },
        body: formData,
      });
      if (!res.ok) throw new Error("שגיאה בשמירת מוצר");
      router.push("/admin/products");
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה");
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
        הוספת מוצר חדש
      </h1>

      {/* Step 1: Upload */}
      {step === "upload" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Garment photo */}
            <div className="space-y-2">
              <label className="block text-sm font-medium">תמונת הפריט</label>
              <label
                className="flex flex-col items-center justify-center w-full h-64 rounded-xl border-2 border-dashed cursor-pointer transition-colors hover:border-[#000000]"
                style={{ borderColor: "#ECECEC", backgroundColor: "#FAFAFA" }}
              >
                {imagePreview ? (
                  <div className="relative w-full h-full">
                    <Image src={imagePreview} alt="preview" fill className="object-contain rounded-xl" />
                  </div>
                ) : (
                  <div className="text-center">
                    <p className="text-4xl mb-2">📸</p>
                    <p className="font-medium">לחצו להעלאת תמונה</p>
                    <p className="text-sm" style={{ color: "#6B6B6B" }}>JPG, PNG עד 10MB</p>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageChange}
                  className="hidden"
                />
              </label>
            </div>

            {/* Size tag photo */}
            <div className="space-y-2">
              <label className="block text-sm font-medium">תמונת תגית מידה</label>
              <label
                className="flex flex-col items-center justify-center w-full h-64 rounded-xl border-2 border-dashed cursor-pointer transition-colors hover:border-[#000000]"
                style={{ borderColor: "#ECECEC", backgroundColor: "#FAFAFA" }}
              >
                {sizeTagPreview ? (
                  <div className="relative w-full h-full">
                    <Image src={sizeTagPreview} alt="size tag" fill className="object-contain rounded-xl" />
                    {sizeTagAnalyzing && (
                      <div className="absolute inset-0 flex items-center justify-center bg-white/70 rounded-xl">
                        <p className="text-sm font-medium">קורא תגית...</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-center">
                    <p className="text-4xl mb-2">🏷️</p>
                    <p className="font-medium">תמונת תגית מידה</p>
                    <p className="text-sm" style={{ color: "#6B6B6B" }}>אופציונלי — לזיהוי אוטומטי</p>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleSizeTagChange}
                  className="hidden"
                />
              </label>

              {sizeTagResult && !sizeTagAnalyzing && (
                <div
                  className="text-xs p-2 rounded"
                  style={{
                    backgroundColor: sizeNeedsAttention ? "#FEF3C7" : "#FAFAFA",
                    color: "#555555",
                  }}
                >
                  <p>
                    <span className="font-semibold">מידה: </span>
                    {sizeTagResult.normalized_size}
                    {sizeTagResult.raw_size ? ` (גולמי: ${sizeTagResult.raw_size})` : ""}
                  </p>
                  {sizeTagResult.brand && <p><span className="font-semibold">מותג: </span>{sizeTagResult.brand}</p>}
                  {sizeTagResult.material && <p><span className="font-semibold">חומר: </span>{sizeTagResult.material}</p>}
                  <p style={{ color: "#6B6B6B" }}>רמת ביטחון: {sizeTagResult.confidence}</p>
                </div>
              )}
              {sizeTagError && <p className="text-xs text-black">{sizeTagError}</p>}
            </div>
          </div>

          {imageFile && (
            <button
              onClick={analyzeImage}
              disabled={analyzing}
              className="w-full py-4 font-semibold text-sm rounded-lg transition-opacity hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
            >
              {analyzing ? "מנתח עם AI..." : "ניתוח AI →"}
            </button>
          )}

          {error && <p className="text-sm text-black">{error}</p>}
        </div>
      )}

      {/* Step 2: Review AI + Fill details */}
      {(step === "review" || step === "details") && (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="flex gap-4">
            {imagePreview && (
              <div className="relative w-24 h-32 rounded-lg overflow-hidden flex-shrink-0 bg-[#F5F5F5]">
                <Image src={imagePreview} alt="product" fill className="object-cover" />
              </div>
            )}
            {aiResult && (
              <div className="text-xs p-3 rounded-lg flex-1" style={{ backgroundColor: "#FAFAFA" }}>
                <p className="font-semibold mb-1">✨ AI זיהה:</p>
                <p style={{ color: "#6B6B6B" }}>
                  {aiResult.garment_type} • {aiResult.style_era} • {aiResult.color_primary}
                  {aiResult.brand_visible ? ` • ${aiResult.brand_visible}` : ""}
                </p>
              </div>
            )}
          </div>

          {/* Generate model photo (FashAI try-on). */}
          <div className="space-y-2 p-3 rounded-lg" style={{ backgroundColor: "#FAFAFA" }}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">תמונה על מודל (AI)</p>
              <button
                type="button"
                onClick={generateModelImage}
                disabled={generatingModel || !form.category || !imageFile}
                className="px-3 py-2 text-xs font-semibold rounded-lg transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
              >
                {generatingModel
                  ? "מייצר..."
                  : generatedPreview
                    ? "✨ צור עוד אחת"
                    : "✨ צור תמונה על מודל"}
              </button>
            </div>
            {!form.category && (
              <p className="text-xs" style={{ color: "#6B6B6B" }}>
                בחרו קטגוריה למטה לפני יצירה
              </p>
            )}
            {modelError && <p className="text-xs text-black">{modelError}</p>}
            {generatedPreview && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <p className="text-xs" style={{ color: "#6B6B6B" }}>מקור</p>
                    <div className="relative w-full aspect-[3/4] rounded-lg overflow-hidden bg-[#F5F5F5]">
                      {imagePreview && (
                        <Image src={imagePreview} alt="original" fill className="object-cover" />
                      )}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs" style={{ color: "#6B6B6B" }}>תוצאה</p>
                    <div className="relative w-full aspect-[3/4] rounded-lg overflow-hidden bg-[#F5F5F5]">
                      <Image src={generatedPreview} alt="generated" fill className="object-cover" />
                    </div>
                  </div>
                </div>
                <p className="text-xs text-center" style={{ color: "#6B6B6B" }}>
                  התמונה שנוצרה תהיה התמונה הראשית של המוצר; תמונת המקור תוצג כתמונה משנית.
                </p>
                <button
                  type="button"
                  onClick={discardGenerated}
                  className="w-full py-2 text-xs font-medium rounded-lg border transition-colors hover:bg-[#FAFAFA]"
                  style={{ borderColor: "#ECECEC", color: "#6B6B6B" }}
                >
                  בטל ושמור רק את תמונת המקור
                </button>
              </div>
            )}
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

            <div className="grid grid-cols-2 gap-3">
              <FormField label="מחיר (₪) *">
                <input
                  type="number"
                  required
                  min="0"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="input-field"
                  dir="ltr"
                />
              </FormField>

              <FormField
                label={
                  sizeTagResult?.raw_size
                    ? `מידה (גולמי: ${sizeTagResult.raw_size})`
                    : "מידה"
                }
              >
                <select
                  value={form.size}
                  onChange={(e) => setForm({ ...form, size: e.target.value })}
                  className="input-field"
                  style={sizeNeedsAttention ? { backgroundColor: "#FEF3C7", borderColor: "#F59E0B" } : undefined}
                >
                  <option value="">בחר</option>
                  {SIZES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                {sizeNeedsAttention && (
                  <p className="text-xs" style={{ color: "#B45309" }}>
                    זיהוי לא ודאי — אמתו ידנית
                  </p>
                )}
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
              disabled={submitting}
              className="flex-1 py-4 font-semibold text-sm rounded-lg transition-opacity hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
            >
              {submitting ? "שומר..." : "פרסום מוצר"}
            </button>
            <button
              type="button"
              onClick={() => setStep("upload")}
              className="px-5 py-4 text-sm rounded-lg border"
              style={{ borderColor: "#ECECEC" }}
            >
              חזרה
            </button>
          </div>
        </form>
      )}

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
