"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CATEGORIES, SIZES, STYLE_ERAS, subcategoriesFor } from "@/lib/utils";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";
import type { AISizeTagResult } from "@/lib/types";

type DraftStatus = "pending" | "analyzing" | "ready" | "error";
type TagStatus = "pending" | "analyzing" | "ready" | "error";
type AiStatus = "idle" | "generating" | "ready" | "error" | "skipped";

interface Draft {
  localId: string;
  file: File;
  previewUrl: string;
  status: DraftStatus;
  error?: string;

  // Size tag side
  tagFile?: File;
  tagPreviewUrl?: string;
  tagStatus?: TagStatus;
  tagError?: string;
  rawSize?: string;
  sizeConfidence?: "low" | "medium" | "high";

  // FashAI try-on. aiUrl is the Supabase URL of the generated model
  // photo when one was successfully produced — that becomes images[0]
  // on publish, and the original imageUrl becomes images[1].
  aiStatus: AiStatus;
  aiUrl?: string;
  aiError?: string;

  // Filled in after analyze
  imageUrl?: string;
  title_he: string;
  title_en: string;
  description_he: string;
  price: string;
  category: string;
  subcategory: string;
  size: string;
  color_primary: string;
  brand: string;
  material: string;
  gender: string;
  style_era: string;
  storage_location: string;
}

// Categories the AI try-on knows how to render. Mirrored from
// generate-model/route.ts so we don't kick off API calls for items
// that will fail server-side anyway.
const AI_SUPPORTED_CATEGORIES = new Set([
  "top",
  "jacket",
  "sweater",
  "dress",
  "bottom",
  "skirt",
]);

// How many files to analyze in parallel. Claude has rate limits, keep
// this conservative.
const ANALYZE_CONCURRENCY = 3;

// FashAI's documented default concurrency cap is 6 simultaneous
// generations across the whole account. Hold the limit at 6 so we
// don't fire a 7th /v1/run that comes back 429 ConcurrencyLimitExceeded.
// (The lib also retries 429s with backoff, but staying under the cap
// avoids the round-trip cost.) The limiter is module-level so multiple
// react-component instances on the page would still share one budget.
const FASHAI_CONCURRENCY = 6;
function createLimiter(concurrency: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  function pump() {
    if (active >= concurrency || queue.length === 0) return;
    active++;
    const fn = queue.shift()!;
    fn();
  }
  return function run<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        fn().then(
          (v) => {
            active--;
            resolve(v);
            pump();
          },
          (e) => {
            active--;
            reject(e);
            pump();
          },
        );
      });
      pump();
    });
  };
}
const fashAiLimiter = createLimiter(FASHAI_CONCURRENCY);

function makeDraft(file: File, defaultPrice: string, defaultLocation: string): Draft {
  return {
    localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    file,
    previewUrl: URL.createObjectURL(file),
    status: "pending",
    aiStatus: "idle",
    title_he: "",
    title_en: "",
    description_he: "",
    price: defaultPrice,
    category: "",
    subcategory: "",
    size: "",
    color_primary: "",
    brand: "",
    material: "",
    gender: "women",
    style_era: "",
    storage_location: defaultLocation,
  };
}

export default function BulkUploadPage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const [defaultPrice, setDefaultPrice] = useState("100");
  const [defaultLocation, setDefaultLocation] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [globalError, setGlobalError] = useState("");
  // Toggleable so the admin can opt out of FashAI for a given batch
  // (each call costs 1 credit). Default ON because that's the headline
  // feature.
  const [autoGenerateAi, setAutoGenerateAi] = useState(true);

  function updateDraft(localId: string, patch: Partial<Draft>) {
    setDrafts((cur) =>
      cur.map((d) => (d.localId === localId ? { ...d, ...patch } : d))
    );
  }

  async function generateAiForDraft(
    localId: string,
    file: File,
    category: string,
    gender: string,
  ) {
    if (!AI_SUPPORTED_CATEGORIES.has(category)) {
      updateDraft(localId, { aiStatus: "skipped" });
      return;
    }
    updateDraft(localId, { aiStatus: "generating", aiError: undefined });
    try {
      const url = await fashAiLimiter(async () => {
        const fd = new FormData();
        fd.append("image", file);
        fd.append("category", category);
        fd.append("gender", gender);
        const res = await fetch("/api/admin/products/generate-model", {
          method: "POST",
          headers: { ...ADMIN_CSRF_FETCH_HEADERS },
          body: fd,
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}) as { error?: string });
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        const j = (await res.json()) as { url: string };
        return j.url;
      });
      updateDraft(localId, { aiStatus: "ready", aiUrl: url });
    } catch (e) {
      updateDraft(localId, {
        aiStatus: "error",
        aiError: e instanceof Error ? e.message : "שגיאה",
      });
    }
  }

  async function analyzeOne(localId: string, file: File) {
    updateDraft(localId, { status: "analyzing" });
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch("/api/admin/products/analyze", {
        method: "POST",
        headers: { ...ADMIN_CSRF_FETCH_HEADERS },
        body: fd,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { imageUrl, ai } = (await res.json()) as {
        imageUrl: string;
        ai: Record<string, string> | null;
      };

      // Merge AI suggestions with any size-tag data that already landed
      // for this draft — the tag may finish before the garment analysis,
      // and we don't want to stomp size/brand/material.
      setDrafts((cur) =>
        cur.map((d) => {
          if (d.localId !== localId) return d;
          const resolvedGender = d.gender || ai?.gender || "women";
          const resolvedCategory = d.category || ai?.garment_type || "";
          // Validate the AI's subcategory slug against the real taxonomy
          // for the resolved (gender, category). Claude is instructed to
          // pick from this list, but drop anything that doesn't match so
          // the <select> never shows an orphan value.
          const aiSub = ai?.subcategory;
          const validSubs = resolvedCategory
            ? subcategoriesFor(resolvedGender, resolvedCategory).map((s) => s.value)
            : [];
          const resolvedSub =
            d.subcategory || (aiSub && validSubs.includes(aiSub) ? aiSub : "");
          return {
            ...d,
            status: "ready",
            imageUrl,
            title_he: d.title_he || ai?.suggested_title_he || "",
            title_en: d.title_en || ai?.suggested_title_en || "",
            description_he: d.description_he || ai?.suggested_description_he || "",
            category: resolvedCategory,
            subcategory: resolvedSub,
            color_primary: d.color_primary || ai?.color_primary || "",
            brand: d.brand || ai?.brand_visible || "",
            gender: resolvedGender,
            style_era: d.style_era || ai?.style_era || "",
          };
        })
      );
      // Kick off the FashAI try-on call for this draft as soon as we
      // know the category. Runs in the background — analyzeOne returns
      // and the queue picks up the next draft while AI generation is
      // still in flight. Read the category directly from the AI
      // response rather than from the setDrafts updater above (which
      // hasn't actually run yet — React batches state updates).
      const aiCategory = typeof ai?.garment_type === "string" ? ai.garment_type : "";
      const aiGender = typeof ai?.gender === "string" ? ai.gender : "women";
      if (autoGenerateAi && aiCategory) {
        void generateAiForDraft(localId, file, aiCategory, aiGender);
      }
    } catch (err) {
      updateDraft(localId, {
        status: "error",
        error: err instanceof Error ? err.message : "שגיאה",
      });
    }
  }

  async function analyzeTagForDraft(localId: string, file: File) {
    updateDraft(localId, { tagStatus: "analyzing", tagError: undefined });
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch("/api/admin/analyze-size-tag", {
        method: "POST",
        headers: { ...ADMIN_CSRF_FETCH_HEADERS },
        body: fd,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: AISizeTagResult = await res.json();

      // Only auto-fill empty fields so we don't overwrite user edits or
      // the garment-analyze result if it happened to fill brand first.
      setDrafts((cur) =>
        cur.map((d) => {
          if (d.localId !== localId) return d;
          const normalized =
            data.normalized_size && data.normalized_size !== "UNKNOWN"
              ? data.normalized_size
              : "";
          return {
            ...d,
            tagStatus: "ready",
            rawSize: data.raw_size ?? undefined,
            sizeConfidence: data.confidence,
            size: d.size || normalized,
            brand: d.brand || data.brand || "",
            material: d.material || data.material || "",
          };
        })
      );
    } catch (err) {
      updateDraft(localId, {
        tagStatus: "error",
        tagError: err instanceof Error ? err.message : "שגיאה",
      });
    }
  }

  /**
   * Run an async worker over an array with a fixed concurrency cap. Each
   * worker pulls the next item off a shared index counter.
   */
  async function runQueue<T>(items: T[], worker: (item: T) => Promise<void>) {
    let idx = 0;
    const workers = Array.from({ length: Math.min(ANALYZE_CONCURRENCY, items.length) }, async () => {
      while (true) {
        const myIdx = idx++;
        if (myIdx >= items.length) return;
        await worker(items[myIdx]);
      }
    });
    await Promise.all(workers);
  }

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setGlobalError("");

    // Sort by file creation time so that when the user also uploads a
    // corresponding tag-photo set, index-based pairing lines up.
    const sorted = Array.from(files).sort(
      (a, b) => a.lastModified - b.lastModified
    );
    const newDrafts = sorted.map((f) => makeDraft(f, defaultPrice, defaultLocation));
    setDrafts((cur) => [...cur, ...newDrafts]);

    // Kick off the analyze queue for just the new drafts
    await runQueue(newDrafts, (d) => analyzeOne(d.localId, d.file));
  }

  async function handleTagFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setGlobalError("");

    const sorted = Array.from(files).sort(
      (a, b) => a.lastModified - b.lastModified
    );

    // Pair each tag to the next draft that doesn't yet have one, in the
    // order drafts were created (which is itself sorted by garment
    // lastModified). This gives us chronological pairing across sets.
    const pairs: Array<{ localId: string; tagFile: File }> = [];
    setDrafts((cur) => {
      const next = [...cur];
      let tagIdx = 0;
      for (let i = 0; i < next.length && tagIdx < sorted.length; i++) {
        if (next[i].tagFile) continue;
        const tagFile = sorted[tagIdx++];
        const tagPreviewUrl = URL.createObjectURL(tagFile);
        pairs.push({ localId: next[i].localId, tagFile });
        next[i] = { ...next[i], tagFile, tagPreviewUrl, tagStatus: "pending" };
      }
      if (tagIdx < sorted.length) {
        setGlobalError(
          `נותרו ${sorted.length - tagIdx} תגיות ללא פריט תואם — הוסיפו תמונות פריטים או הסירו תגיות עודפות`
        );
      }
      return next;
    });

    await runQueue(pairs, (p) => analyzeTagForDraft(p.localId, p.tagFile));
  }

  function removeDraft(localId: string) {
    setDrafts((cur) => {
      const target = cur.find((d) => d.localId === localId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        if (target.tagPreviewUrl) URL.revokeObjectURL(target.tagPreviewUrl);
      }
      return cur.filter((d) => d.localId !== localId);
    });
  }

  function removeTagFromDraft(localId: string) {
    setDrafts((cur) =>
      cur.map((d) => {
        if (d.localId !== localId) return d;
        if (d.tagPreviewUrl) URL.revokeObjectURL(d.tagPreviewUrl);
        return {
          ...d,
          tagFile: undefined,
          tagPreviewUrl: undefined,
          tagStatus: undefined,
          tagError: undefined,
          rawSize: undefined,
          sizeConfidence: undefined,
        };
      })
    );
  }

  async function publishAll() {
    setGlobalError("");

    const ready = drafts.filter((d) => d.status === "ready");
    if (ready.length === 0) {
      setGlobalError("אין טיוטות מוכנות לפרסום");
      return;
    }

    // Validate each ready draft client-side first so we don't ship a
    // half-filled batch to the server and get a blanket 400.
    for (const d of ready) {
      if (!d.title_he || !d.category || !d.price || parseFloat(d.price) <= 0) {
        setGlobalError(
          `יש למלא שם, קטגוריה ומחיר לכל הטיוטות לפני הפרסום (ראה: ${d.title_he || d.file.name})`
        );
        return;
      }
    }

    setPublishing(true);
    try {
      const res = await fetch("/api/admin/products/bulk", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...ADMIN_CSRF_FETCH_HEADERS,
        },
        body: JSON.stringify({
          drafts: ready.map((d) => ({
            // AI photo (if any) goes first, original second — same
            // order as the single-product flow.
            images: d.aiUrl ? [d.aiUrl, d.imageUrl] : [d.imageUrl],
            imageUrl: d.imageUrl,
            title_he: d.title_he,
            title_en: d.title_en,
            description_he: d.description_he,
            price: parseFloat(d.price),
            category: d.category,
            subcategory: d.subcategory || undefined,
            size: d.size,
            color_primary: d.color_primary,
            brand: d.brand,
            material: d.material,
            gender: d.gender,
            style_era: d.style_era,
            storage_location: d.storage_location,
          })),
        }),
      });
      if (!res.ok) {
        const { error } = (await res.json().catch(() => ({ error: null }))) as {
          error?: string;
        };
        throw new Error(error ?? "שגיאה בפרסום");
      }
      router.push("/admin/products");
      router.refresh();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "שגיאה");
      setPublishing(false);
    }
  }

  const readyCount = drafts.filter((d) => d.status === "ready").length;
  const analyzingCount = drafts.filter((d) => d.status === "analyzing").length;
  const taggedCount = drafts.filter((d) => d.tagFile).length;
  const tagAnalyzingCount = drafts.filter((d) => d.tagStatus === "analyzing").length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
            העלאה מרובה
          </h1>
          <p className="text-sm" style={{ color: "#6B6B6B" }}>
            העלו מספר תמונות, ה-AI יקטלג כל פריט אוטומטית, לאחר מכן תעברו ותפרסמו יחד
          </p>
        </div>
        <Link href="/admin/products" className="text-sm" style={{ color: "#6B6B6B" }}>
          ← חזרה לרשימה
        </Link>
      </div>

      {/* Controls: default price + file picker */}
      <div className="flex flex-wrap items-end gap-3 p-4 rounded-xl" style={{ backgroundColor: "#FAFAFA" }}>
        <div className="space-y-1.5">
          <label className="block text-xs font-medium">מחיר ברירת מחדל (₪)</label>
          <input
            type="number"
            min="0"
            value={defaultPrice}
            onChange={(e) => setDefaultPrice(e.target.value)}
            className="input-field"
            dir="ltr"
            style={{ width: "120px" }}
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-medium">מיקום במחסן</label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={defaultLocation}
              onChange={(e) => setDefaultLocation(e.target.value)}
              placeholder="A3"
              className="input-field"
              dir="ltr"
              style={{ width: "120px" }}
            />
            <button
              type="button"
              onClick={() =>
                setDrafts((cur) =>
                  cur.map((d) => ({ ...d, storage_location: defaultLocation }))
                )
              }
              disabled={drafts.length === 0}
              className="px-3 text-xs rounded-lg border transition-colors hover:bg-[#000000] hover:text-white hover:border-[#000000] disabled:opacity-40"
              style={{ borderColor: "#ECECEC", cursor: "pointer" }}
              title="החל את המיקום על כל הטיוטות הקיימות"
            >
              החל על הכל
            </button>
          </div>
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-medium">תמונת מודל AI</label>
          <label
            className="flex items-center gap-2 text-xs px-3 py-2 rounded-lg border cursor-pointer transition-colors hover:bg-white"
            style={{ borderColor: "#ECECEC", backgroundColor: "#FFFFFF" }}
            title="צור אוטומטית תמונת מודל לכל פריט (אשראי FashAI לכל תמונה)"
          >
            <input
              type="checkbox"
              checked={autoGenerateAi}
              onChange={(e) => setAutoGenerateAi(e.target.checked)}
            />
            צור אוטומטית
          </label>
        </div>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="px-5 py-2.5 text-sm font-semibold rounded-lg"
          style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
        >
          + תמונות פריטים
        </button>
        <button
          type="button"
          onClick={() => tagInputRef.current?.click()}
          className="px-5 py-2.5 text-sm font-semibold rounded-lg border"
          style={{
            borderColor: "#000000",
            color: "#000000",
            backgroundColor: "#FFFFFF",
            cursor: "pointer",
          }}
        >
          + תמונות תגיות
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            if (inputRef.current) inputRef.current.value = "";
          }}
        />
        <input
          ref={tagInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            handleTagFiles(e.target.files);
            if (tagInputRef.current) tagInputRef.current.value = "";
          }}
        />
      </div>

      <p className="text-xs" style={{ color: "#6B6B6B" }}>
        טיפ: צלמו כל פריט ואז את התגית שלו ברצף. הקבצים ימוינו לפי זמן הצילום
        ויותאמו זה לזה אוטומטית.
      </p>

      {/* Status bar */}
      {drafts.length > 0 && (
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span>
            סה״כ: <strong>{drafts.length}</strong>
          </span>
          <span style={{ color: "#6B6B6B" }}>•</span>
          <span>
            מוכנים: <strong style={{ color: "#5A6B4A" }}>{readyCount}</strong>
          </span>
          {analyzingCount > 0 && (
            <>
              <span style={{ color: "#6B6B6B" }}>•</span>
              <span>
                בניתוח: <strong style={{ color: "#000000" }}>{analyzingCount}</strong>
              </span>
            </>
          )}
          <span style={{ color: "#6B6B6B" }}>•</span>
          <span>
            עם תגית: <strong>{taggedCount}</strong>/{drafts.length}
          </span>
          {tagAnalyzingCount > 0 && (
            <>
              <span style={{ color: "#6B6B6B" }}>•</span>
              <span>
                קורא תגיות: <strong style={{ color: "#000000" }}>{tagAnalyzingCount}</strong>
              </span>
            </>
          )}
        </div>
      )}

      {/* Drafts grid */}
      {drafts.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {drafts.map((d) => (
            <DraftCard
              key={d.localId}
              draft={d}
              onChange={(patch) => updateDraft(d.localId, patch)}
              onRemove={() => removeDraft(d.localId)}
              onRetry={() => analyzeOne(d.localId, d.file)}
              onRemoveTag={() => removeTagFromDraft(d.localId)}
              onRetryTag={() =>
                d.tagFile && analyzeTagForDraft(d.localId, d.tagFile)
              }
              onRegenerateAi={() => generateAiForDraft(d.localId, d.file, d.category, d.gender)}
              onClearAi={() => updateDraft(d.localId, { aiStatus: "skipped", aiUrl: undefined, aiError: undefined })}
            />
          ))}
        </div>
      )}

      {globalError && <p className="text-sm text-black">{globalError}</p>}

      {drafts.length > 0 && (
        <button
          type="button"
          onClick={publishAll}
          disabled={publishing || readyCount === 0}
          className="w-full py-4 font-semibold text-sm rounded-lg transition-opacity hover:opacity-90 disabled:opacity-60"
          style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
        >
          {publishing ? "מפרסם..." : `פרסום ${readyCount} מוצרים`}
        </button>
      )}

      <style jsx global>{`
        .input-field {
          width: 100%;
          padding: 8px 12px;
          border: 1px solid #ECECEC;
          border-radius: 6px;
          background: #FFFFFF;
          font-size: 13px;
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

function DraftCard({
  draft,
  onChange,
  onRemove,
  onRetry,
  onRemoveTag,
  onRetryTag,
  onRegenerateAi,
  onClearAi,
}: {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
  onRemove: () => void;
  onRetry: () => void;
  onRemoveTag: () => void;
  onRetryTag: () => void;
  onRegenerateAi: () => void;
  onClearAi: () => void;
}) {
  const sizeNeedsAttention =
    draft.tagStatus === "ready" &&
    (draft.sizeConfidence === "low" || !draft.size);

  // Hero carousel: when both an AI photo and the flat-lay original
  // exist, the admin can flip between them with the side arrows. The
  // AI photo is index 0 (matches what publishes as images[0]); the
  // hanger is index 1.
  const heroSlides = draft.aiUrl
    ? [draft.aiUrl, draft.previewUrl]
    : [draft.previewUrl];
  const [heroIndex, setHeroIndex] = useState(0);
  // Reset to slide 0 whenever the AI image becomes available so the
  // freshly-generated version is shown first.
  useEffect(() => {
    setHeroIndex(0);
  }, [draft.aiUrl]);
  const safeHeroIndex = Math.min(heroIndex, heroSlides.length - 1);
  const heroSrc = heroSlides[safeHeroIndex];
  const hasMultipleHero = heroSlides.length > 1;

  function stepHero(delta: number, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setHeroIndex((i) => (i + delta + heroSlides.length) % heroSlides.length);
  }

  return (
    <div className="rounded-xl overflow-hidden border" style={{ borderColor: "#ECECEC", backgroundColor: "#FFFFFF" }}>
      <div className="relative w-full aspect-[3/4] bg-[#F5F5F5]">
        <Image
          src={heroSrc}
          alt="preview"
          fill
          className="object-contain"
          unoptimized
        />
        {hasMultipleHero && (
          <>
            <button
              type="button"
              onClick={(e) => stepHero(-1, e)}
              aria-label="תמונה קודמת"
              className="absolute top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center transition-opacity hover:opacity-90"
              style={{
                insetInlineStart: "0.5rem",
                backgroundColor: "rgba(255,255,255,0.92)",
                color: "#000",
                boxShadow: "0 1px 4px rgba(0,0,0,0.12)",
                cursor: "pointer",
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
            <button
              type="button"
              onClick={(e) => stepHero(1, e)}
              aria-label="תמונה הבאה"
              className="absolute top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center transition-opacity hover:opacity-90"
              style={{
                insetInlineEnd: "0.5rem",
                backgroundColor: "rgba(255,255,255,0.92)",
                color: "#000",
                boxShadow: "0 1px 4px rgba(0,0,0,0.12)",
                cursor: "pointer",
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <span
              className="absolute bottom-2 left-1/2 -translate-x-1/2 text-[10px] font-medium px-2 py-0.5 rounded-full"
              style={{ backgroundColor: "rgba(255,255,255,0.85)", color: "#333" }}
            >
              {safeHeroIndex === 0 ? "AI" : "מקור"}
            </span>
          </>
        )}
        <button
          type="button"
          onClick={onRemove}
          className="absolute top-2 left-2 w-7 h-7 rounded-full text-xs font-bold"
          style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
          aria-label="הסר"
        >
          ×
        </button>
        {/* Status badge */}
        <div
          className="absolute top-2 right-2 px-2 py-1 rounded-full text-[11px] font-semibold"
          style={{
            backgroundColor:
              draft.status === "ready"
                ? "#5A6B4A"
                : draft.status === "error"
                ? "#000000"
                : "#00000099",
            color: "#FFFFFF",
          }}
        >
          {draft.status === "pending" && "ממתין"}
          {draft.status === "analyzing" && "מנתח..."}
          {draft.status === "ready" && "✓ מוכן"}
          {draft.status === "error" && "שגיאה"}
        </div>

        {/* AI try-on status badge + actions — only shows once analysis
            is done so it doesn't clutter the card while categorization
            is in flight. Click the badge while idle/ready/error/skipped
            to regenerate; the small × clears the AI image and keeps the
            hanger only. */}
        {draft.status === "ready" && (
          <div className="absolute top-10 right-2 flex gap-1">
            <button
              type="button"
              onClick={onRegenerateAi}
              disabled={draft.aiStatus === "generating" || !AI_SUPPORTED_CATEGORIES.has(draft.category)}
              className="px-2 py-1 rounded-full text-[10px] font-semibold flex items-center gap-1 disabled:opacity-60"
              style={{
                backgroundColor:
                  draft.aiStatus === "ready"
                    ? "#3B82F6CC"
                    : draft.aiStatus === "error"
                    ? "#000000"
                    : draft.aiStatus === "skipped"
                    ? "#6B6B6B99"
                    : "#3B82F6CC",
                color: "#FFFFFF",
                cursor: draft.aiStatus === "generating" ? "default" : "pointer",
              }}
              title={
                draft.aiError ??
                (draft.aiStatus === "ready"
                  ? "צור תמונת AI חדשה"
                  : draft.aiStatus === "skipped"
                  ? "צור תמונת AI"
                  : undefined)
              }
            >
              {draft.aiStatus === "idle" && "✨ צור AI"}
              {draft.aiStatus === "generating" && "✨ AI..."}
              {draft.aiStatus === "ready" && "✨ AI ↻"}
              {draft.aiStatus === "skipped" && "✨ צור AI"}
              {draft.aiStatus === "error" && "✨ נסה שוב"}
            </button>
            {draft.aiUrl && draft.aiStatus !== "generating" && (
              <button
                type="button"
                onClick={onClearAi}
                className="w-6 h-6 rounded-full text-[12px] font-bold"
                style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
                title="הסר תמונת AI ושמור רק את תמונת המקור"
                aria-label="הסר תמונת AI"
              >
                ×
              </button>
            )}
          </div>
        )}

        {/* Size tag thumb in bottom-left corner of the preview */}
        {draft.tagPreviewUrl && (
          <div
            className="absolute bottom-2 left-2 w-16 h-16 rounded-lg overflow-hidden border-2 bg-white"
            style={{ borderColor: "#FFFFFF" }}
          >
            <Image
              src={draft.tagPreviewUrl}
              alt="size tag"
              fill
              className="object-cover"
              unoptimized
            />
            {draft.tagStatus === "analyzing" && (
              <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-[9px] font-semibold text-center">
                קורא...
              </div>
            )}
            <button
              type="button"
              onClick={onRemoveTag}
              className="absolute -top-1 -right-1 w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center"
              style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
              aria-label="הסר תגית"
            >
              ×
            </button>
          </div>
        )}
      </div>

      {draft.status === "error" ? (
        <div className="p-4 text-sm space-y-2">
          <p className="text-black">{draft.error ?? "שגיאה בניתוח"}</p>
          <button
            type="button"
            onClick={onRetry}
            className="text-xs px-3 py-1.5 rounded border"
            style={{ borderColor: "#ECECEC", cursor: "pointer" }}
          >
            נסה שוב
          </button>
        </div>
      ) : draft.status === "ready" ? (
        <div className="p-3 space-y-2.5 text-sm">
          <input
            type="text"
            placeholder="שם עברית *"
            value={draft.title_he}
            onChange={(e) => onChange({ title_he: e.target.value })}
            className="input-field font-medium"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              placeholder="מחיר ₪ *"
              value={draft.price}
              onChange={(e) => onChange({ price: e.target.value })}
              className="input-field"
              dir="ltr"
            />
            <select
              value={draft.category}
              onChange={(e) =>
                onChange({ category: e.target.value, subcategory: "" })
              }
              className="input-field"
            >
              <option value="">קטגוריה *</option>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          {(() => {
            const subs = subcategoriesFor(draft.gender, draft.category);
            if (subs.length === 0) return null;
            return (
              <select
                value={draft.subcategory}
                onChange={(e) => onChange({ subcategory: e.target.value })}
                className="input-field"
              >
                <option value="">תת־קטגוריה</option>
                {subs.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            );
          })()}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <select
                value={draft.size}
                onChange={(e) => onChange({ size: e.target.value })}
                className="input-field"
                style={
                  sizeNeedsAttention
                    ? { backgroundColor: "#FEF3C7", borderColor: "#F59E0B" }
                    : undefined
                }
              >
                <option value="">
                  {draft.rawSize ? `מידה (${draft.rawSize})` : "מידה"}
                </option>
                {SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              {sizeNeedsAttention && (
                <p className="text-[10px]" style={{ color: "#B45309" }}>
                  זיהוי לא ודאי — אמתו ידנית
                </p>
              )}
            </div>
            <select
              value={draft.style_era}
              onChange={(e) => onChange({ style_era: e.target.value })}
              className="input-field"
            >
              <option value="">תקופה</option>
              {STYLE_ERAS.map((e) => (
                <option key={e.value} value={e.value}>
                  {e.label}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            placeholder="מותג"
            value={draft.brand}
            onChange={(e) => onChange({ brand: e.target.value })}
            className="input-field"
          />
          <input
            type="text"
            placeholder="חומר"
            value={draft.material}
            onChange={(e) => onChange({ material: e.target.value })}
            className="input-field"
          />
          <input
            type="text"
            placeholder="מיקום במחסן"
            value={draft.storage_location}
            onChange={(e) => onChange({ storage_location: e.target.value })}
            className="input-field"
            dir="ltr"
          />

          {draft.tagStatus === "ready" && (draft.rawSize || draft.brand || draft.material) && (
            <div
              className="text-[11px] p-2 rounded space-y-0.5"
              style={{ backgroundColor: "#FAFAFA", color: "#555555" }}
            >
              <p className="font-semibold" style={{ color: "#6B6B6B" }}>
                זוהה מהתגית
              </p>
              {draft.rawSize && (
                <p>מידה: {draft.size || "—"}{draft.rawSize ? ` (גולמי: ${draft.rawSize})` : ""}</p>
              )}
              {draft.brand && <p>מותג: {draft.brand}</p>}
              {draft.material && <p>חומר: {draft.material}</p>}
              {draft.sizeConfidence && (
                <p style={{ color: "#6B6B6B" }}>רמת ביטחון: {draft.sizeConfidence}</p>
              )}
            </div>
          )}

          {draft.tagStatus === "error" && (
            <div className="flex items-center justify-between text-[11px] p-2 rounded" style={{ backgroundColor: "#FEF2F2", color: "#991B1B" }}>
              <span>שגיאה בקריאת תגית: {draft.tagError}</span>
              <button
                type="button"
                onClick={onRetryTag}
                className="underline font-semibold"
              >
                נסה שוב
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="p-4 text-sm" style={{ color: "#6B6B6B" }}>
          ה-AI בודק את התמונה…
        </div>
      )}
    </div>
  );
}
