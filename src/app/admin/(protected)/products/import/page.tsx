"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";
import {
  CUT_OPTIONS,
  RISE_OPTIONS,
  TEE_TYPE_OPTIONS,
  hasCut,
  hasTeeType,
} from "@/lib/garmentAttrs";

/**
 * Batch importer — "prove one folder first" phase.
 *
 * Pick ONE batch folder (e.g. "1 קדימה"). The browser hands us every
 * file with its webkitRelativePath, so we reconstruct the verified
 * structure WITHOUT needing disk access on the server:
 *
 *   <folder>/DSC*.JPG | PXL_*.jpg   → product photos, sorted by name,
 *                                     consecutive pairs = [front, back]
 *   <folder>/tags/*.jpg             → 1 tag per item (order toggle)
 *
 * Background removal is intentionally NOT done here. Trying to run
 * @imgly in Vercel serverless and then in the browser produced a long
 * chain of environment-specific failures (500s, CDN fetch, missing
 * models, CSP/ONNX-WASM). The proven path is the offline Node script
 * scripts/fix-hanger-images.ts (commit 3c6216f) — it runs @imgly on a
 * real machine where the model just resolves from node_modules. So:
 * the importer uploads RAW photos and posts items LIVE (status
 * available) flagged bg_removed=false ("רקע לא הוסר" in the admin
 * table). AFTER the run you do bg-removal + #F8F8F8 gray with:
 *   npx tsx scripts/fix-hanger-images.ts
 * which swaps the gray image URLs in place and clears the flag,
 * processing only the still-flagged items.
 *
 * Each item → /api/admin/products/import-item (upload + AI categorize +
 * starting price + verbatim size + size_bucket). Prices are clamped
 * server-side into the category band so a model error can't put an
 * absurd price up.
 */

interface DraftItem {
  key: string;
  front: File;
  back: File;
  tag: File | null;
  // Local object-URL previews — available immediately on folder pick
  // so the front/back/tag pairing can be eyeballed BEFORE analysis.
  frontPrev: string;
  backPrev: string;
  tagPrev: string | null;
  status: "pending" | "working" | "ready" | "error";
  error?: string;
  // filled from the API
  images?: string[];
  tagImageUrl?: string | null;
  title_he: string;
  title_en?: string;
  category: string;
  subcategory?: string | null;
  color_primary?: string | null;
  style_era?: string | null;
  gender?: string;
  condition_notes?: string;
  size: string;
  size_bucket?: string;
  size_estimated?: boolean;
  cut?: string | null;
  rise?: string | null;
  tee_type?: string | null;
  brand?: string | null;
  material?: string | null;
  price: number; // shekels (skill-driven, rounded to 10)
  price_note?: string | null;
  price_confidence?: string | null;
  ai_confidence?: string | null;
}

const PROD_RE = /^(DSC|PXL_).*\.(jpe?g|png|webp)$/i;
const CONCURRENCY = 3;

/**
 * Downscale a full-res camera/phone JPEG in the browser before upload.
 * Vintage DSC files are 8–15 MB each; three per request blows past
 * Vercel's request limit (→ HTTP 413) and our 10 MB/image guard.
 * 1800px longest side @ q0.82 is plenty for product photos and lands
 * around 400–900 KB. `imageOrientation:"from-image"` respects EXIF
 * rotation (phone shots). Falls back to the original on any failure.
 */
async function downscale(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file, {
      imageOrientation: "from-image",
    });
    const max = 1800;
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const blob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.82)
    );
    if (!blob) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } catch {
    return file; // server will 413 if still too big — surfaced per item
  }
}


export default function ImportPage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [folderName, setFolderName] = useState("");
  const [tagsReversed, setTagsReversed] = useState(true);
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [phase, setPhase] = useState<"pick" | "review">("pick");
  const [running, setRunning] = useState(false);
  const [publishMsg, setPublishMsg] = useState("");
  const [parseError, setParseError] = useState("");
  const [zoom, setZoom] = useState<string | null>(null);

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    setParseError("");
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    // webkitRelativePath looks like "1 קדימה/DSC00801.JPG" or
    // "1 קדימה/tags/177....jpg". Group by the top folder.
    const rel = (f: File) =>
      (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const top = rel(files[0]).split("/")[0];
    setFolderName(top);

    const products = files
      .filter((f) => {
        const parts = rel(f).split("/");
        return parts.length === 2 && PROD_RE.test(f.name); // directly in folder
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    const tags = files
      .filter((f) => rel(f).split("/").includes("tags"))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    if (products.length === 0) {
      setParseError(
        "לא נמצאו תמונות מוצר (DSC*/PXL_*) ישירות בתיקייה שנבחרה."
      );
      return;
    }
    if (products.length % 2 !== 0) {
      setParseError(
        `מספר תמונות המוצר אי-זוגי (${products.length}). מצופה זוגות [פנים, גב].`
      );
      return;
    }

    // Revoke previews from any prior pick so we don't leak object URLs.
    setDrafts((prev) => {
      prev.forEach((d) => {
        URL.revokeObjectURL(d.frontPrev);
        URL.revokeObjectURL(d.backPrev);
        if (d.tagPrev) URL.revokeObjectURL(d.tagPrev);
      });
      return prev;
    });

    const orderedTags = tagsReversed ? [...tags].reverse() : tags;
    const items: DraftItem[] = [];
    for (let i = 0; i < products.length; i += 2) {
      const idx = i / 2;
      const front = products[i];
      const back = products[i + 1];
      const tag = orderedTags[idx] ?? null;
      items.push({
        key: `${top}-${idx}`,
        front,
        back,
        tag,
        frontPrev: URL.createObjectURL(front),
        backPrev: URL.createObjectURL(back),
        tagPrev: tag ? URL.createObjectURL(tag) : null,
        status: "pending",
        title_he: "",
        category: "",
        size: "",
        price: 0,
      });
    }
    setDrafts(items);
    setPhase("review");
  }

  async function runOne(d: DraftItem): Promise<DraftItem> {
    const fd = new FormData();
    // Raw photos, only downscaled (HTTP 413 guard). Background removal
    // + #F8F8F8 gray is applied afterward by scripts/fix-hanger-images.ts.
    const [f, b, t] = await Promise.all([
      downscale(d.front),
      downscale(d.back),
      d.tag ? downscale(d.tag) : Promise.resolve(null),
    ]);
    fd.append("front", f);
    fd.append("back", b);
    if (t) fd.append("tag", t);
    const res = await fetch("/api/admin/products/import-item", {
      method: "POST",
      headers: { ...ADMIN_CSRF_FETCH_HEADERS },
      body: fd,
    });
    if (!res.ok) {
      const b = await res.json().catch(() => ({}));
      return { ...d, status: "error", error: b.error ?? `HTTP ${res.status}` };
    }
    const { draft } = await res.json();
    return {
      ...d,
      status: "ready",
      images: draft.images,
      tagImageUrl: draft.tagImageUrl,
      title_he: draft.title_he ?? "",
      title_en: draft.title_en ?? "",
      category: draft.category ?? "",
      subcategory: draft.subcategory ?? null,
      color_primary: draft.color_primary ?? null,
      style_era: draft.style_era ?? null,
      gender: draft.gender ?? "women",
      condition_notes: draft.condition_notes ?? "",
      size: draft.size ?? "",
      size_bucket: draft.size_bucket ?? "",
      size_estimated: draft.size_estimated ?? false,
      cut: draft.cut ?? null,
      rise: draft.rise ?? null,
      tee_type: draft.tee_type ?? null,
      brand: draft.brand ?? null,
      material: draft.material ?? null,
      price: draft.price ?? 0,
      price_note: draft.price_note ?? null,
      price_confidence: draft.price_confidence ?? null,
      ai_confidence: draft.ai_confidence ?? null,
    };
  }

  async function analyzeAll() {
    setRunning(true);
    const queue = drafts.map((_, i) => i);
    const work = async () => {
      while (queue.length) {
        const i = queue.shift()!;
        setDrafts((cur) =>
          cur.map((d, j) => (j === i ? { ...d, status: "working" } : d))
        );
        const updated = await runOne(drafts[i]);
        setDrafts((cur) => cur.map((d, j) => (j === i ? updated : d)));
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, work));
    setRunning(false);
  }

  function patch(key: string, p: Partial<DraftItem>) {
    setDrafts((cur) => cur.map((d) => (d.key === key ? { ...d, ...p } : d)));
  }

  async function publish() {
    setPublishMsg("");
    const ready = drafts.filter((d) => d.status === "ready");
    const bad = ready.filter(
      (d) => !d.title_he || !d.category || !(d.price > 0)
    );
    if (ready.length === 0) {
      setPublishMsg("אין פריטים מוכנים לפרסום.");
      return;
    }
    if (bad.length > 0) {
      setPublishMsg(
        `${bad.length} פריטים חסרים כותרת/קטגוריה/מחיר — תקן לפני פרסום.`
      );
      return;
    }
    setRunning(true);
    const res = await fetch("/api/admin/products/bulk", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...ADMIN_CSRF_FETCH_HEADERS,
      },
      body: JSON.stringify({
        drafts: ready.map((d) => ({
          images: d.images,
          imageUrl: d.images?.[0],
          title_he: d.title_he,
          title_en: d.title_en || undefined,
          price: d.price,
          category: d.category,
          subcategory: d.subcategory || undefined,
          size: d.size || undefined,
          size_bucket: d.size_bucket || undefined,
          size_estimated: d.size_estimated || undefined,
          cut: d.cut || undefined,
          rise: d.rise || undefined,
          tee_type: d.tee_type || undefined,
          color_primary: d.color_primary || undefined,
          brand: d.brand || undefined,
          material: d.material || undefined,
          gender: d.gender || undefined,
          style_era: d.style_era || undefined,
          condition_notes: d.condition_notes || undefined,
          // The picked folder is the physical location for the whole
          // batch (e.g. "1 קדימה") — store it so items are findable.
          storage_location: folderName || undefined,
          // Posted LIVE with the raw photo, flagged bg_removed:false.
          // `npx tsx scripts/fix-hanger-images.ts` later removes the
          // background, composites the #F8F8F8 gray, and clears the
          // flag — only touching the still-flagged items.
          status: "available",
          bg_removed: false,
        })),
      }),
    });
    if (!res.ok) {
      setRunning(false);
      const b = await res.json().catch(() => ({}));
      setPublishMsg(b.error ?? "שגיאה בפרסום");
      return;
    }
    const { inserted, ids } = await res.json();
    const idList: string[] = Array.isArray(ids) ? ids : [];

    // FashAI model photo per just-published item — server-side (the
    // API key lives in Vercel). The /tryon route is idempotent per
    // product (skips anything that already has an ai- image), so a
    // partial/failed run is safe to repeat by publishing again.
    let done = 0;
    let okc = 0;
    let failc = 0;
    const q = [...idList];
    const worker = async () => {
      while (q.length) {
        const pid = q.shift()!;
        try {
          const r = await fetch(`/api/admin/products/${pid}/tryon`, {
            method: "POST",
            headers: { ...ADMIN_CSRF_FETCH_HEADERS },
          });
          const b = await r.json().catch(() => ({}));
          if (r.ok && b.ok) okc++;
          else if (!(r.ok && b.skipped)) failc++;
        } catch {
          failc++;
        }
        done++;
        setPublishMsg(
          `${inserted} פורסמו. תמונות מודל (FashAI): ${done}/${idList.length} ✓${okc}${
            failc ? ` ✗${failc}` : ""
          }`
        );
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(3, idList.length || 1) }, worker)
    );
    setRunning(false);
    setPublishMsg(
      `הושלם — ${inserted} פורסמו, ${okc} תמונות מודל נוצרו` +
        (failc
          ? `, ${failc} נכשלו (לחיצה חוזרת על "פרסם" תדלג על מה שכבר נוצר)`
          : "") +
        `. להסרת רקע הרץ npx tsx scripts/fix-hanger-images.ts.`
    );
    setTimeout(() => router.push("/admin/products"), 3000);
  }

  const counts = useMemo(() => {
    const c = { ready: 0, err: 0, pend: 0 };
    drafts.forEach((d) => {
      if (d.status === "ready") c.ready++;
      else if (d.status === "error") c.err++;
      else c.pend++;
    });
    return c;
  }, [drafts]);

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
          ייבוא אצווה (בדיקת תיקייה אחת)
        </h1>
        <p className="text-sm mt-1" style={{ color: "#6B6B6B" }}>
          בחר תיקייה אחת (למשל "1 קדימה"). כל פריט = 2 תמונות מוצר רצופות
          [פנים, גב] + תווית מתיקיית tags. ה-AI ממלא קטגוריה, מידה ומחיר.
          "פרסם" יוצר גם תמונת מודל לכל פריט דרך FashAI (צורך קרדיטים).
          הפריטים עולים עם הרקע המקורי ומסומנים "רקע לא הוסר"; הרצת
          npx tsx scripts/fix-hanger-images.ts מסירה רקע ומנקה את הסימון.
        </p>
      </div>

      {phase === "pick" && (
        <div
          className="rounded-xl p-6 space-y-4"
          style={{ backgroundColor: "#FAFAFA" }}
        >
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={tagsReversed}
              onChange={(e) => setTagsReversed(e.target.checked)}
              className="w-4 h-4 accent-black"
            />
            סדר התוויות הפוך ביחס לתמונות (לפי מה שראינו — נסה לכבות אם
            התוויות לא תואמות)
          </label>
          {/* webkitdirectory: non-standard attr, set via ref-less prop */}
          <input
            ref={inputRef}
            type="file"
            onChange={onPick}
            // @ts-expect-error non-standard but supported by Chromium/Safari
            webkitdirectory=""
            directory=""
            multiple
            className="block text-sm"
          />
          {parseError && (
            <p className="text-sm" style={{ color: "#B00000" }}>
              {parseError}
            </p>
          )}
          <p className="text-xs" style={{ color: "#6B6B6B" }}>
            עובד ב-Chrome/Edge. אחרי הבחירה תופיע רשימת הפריטים לבדיקה.
          </p>
        </div>
      )}

      {phase === "review" && (
        <>
          <div
            className="flex flex-wrap items-center gap-4 rounded-lg p-4 text-sm"
            style={{ backgroundColor: "#FAFAFA" }}
          >
            <span>
              תיקייה: <strong>{folderName}</strong>
            </span>
            <span>{drafts.length} פריטים</span>
            <span style={{ color: "#5A6B4A" }}>מוכן: {counts.ready}</span>
            <span style={{ color: "#B00000" }}>שגיאות: {counts.err}</span>
            <span style={{ color: "#6B6B6B" }}>ממתין: {counts.pend}</span>
            <div className="flex-1" />
            <button
              onClick={analyzeAll}
              disabled={running}
              className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50"
              style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
            >
              {running ? "מנתח..." : "נתח הכל (AI)"}
            </button>
            <button
              onClick={publish}
              disabled={running || counts.ready === 0}
              className="px-4 py-2 rounded-lg text-sm font-semibold border disabled:opacity-50"
              style={{ borderColor: "#000000" }}
            >
פרסם + תמונות מודל ({counts.ready})
            </button>
          </div>
          {publishMsg && (
            <p className="text-sm" style={{ color: "#333333" }}>
              {publishMsg}
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {drafts.map((d) => (
              <div
                key={d.key}
                className="rounded-xl p-4 border"
                style={{
                  borderColor:
                    d.status === "error"
                      ? "#B00000"
                      : d.status === "ready"
                        ? "#5A6B4A"
                        : "#ECECEC",
                }}
              >
                <div className="flex gap-2 mb-3">
                  {/* Before analysis: raw local previews. After: the
                      uploaded photos (still raw background — gray is
                      applied later by fix-hanger-images.ts). Click any
                      photo to zoom. */}
                  {(d.status === "ready" && d.images?.length
                    ? [
                        { u: d.images[0], label: "פנים" },
                        ...(d.images[1]
                          ? [{ u: d.images[1], label: "גב" }]
                          : []),
                        ...(d.tagImageUrl
                          ? [{ u: d.tagImageUrl, label: "תווית" }]
                          : []),
                      ]
                    : [
                        { u: d.frontPrev, label: "פנים" },
                        { u: d.backPrev, label: "גב" },
                        ...(d.tagPrev
                          ? [{ u: d.tagPrev, label: "תווית" }]
                          : []),
                      ]
                  ).map((img, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setZoom(img.u)}
                      className="relative shrink-0"
                      title={`${img.label} — לחץ להגדלה`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={img.u}
                        alt={img.label}
                        className="w-16 h-20 object-cover rounded border"
                        style={{ borderColor: "#ECECEC" }}
                      />
                      <span
                        className="absolute bottom-0 inset-x-0 text-[9px] text-center text-white"
                        style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
                      >
                        {img.label}
                      </span>
                    </button>
                  ))}
                  <div className="text-xs" style={{ color: "#6B6B6B" }}>
                    <div>{d.front.name}</div>
                    <div>{d.back.name}</div>
                    <div>{d.tag?.name ?? "— אין תווית —"}</div>
                    <div className="mt-1">
                      {d.status === "working"
                        ? "מנתח..."
                        : d.status === "error"
                          ? `שגיאה: ${d.error}`
                          : d.status === "ready"
                            ? `מוכן · ביטחון ${d.ai_confidence ?? "?"}`
                            : "ממתין — בדוק שהתמונות והתווית תואמות"}
                    </div>
                  </div>
                </div>
                {d.status === "ready" && (
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <input
                      className="border rounded px-2 py-1 col-span-2"
                      value={d.title_he}
                      onChange={(e) => patch(d.key, { title_he: e.target.value })}
                      placeholder="כותרת"
                    />
                    <input
                      className="border rounded px-2 py-1"
                      value={d.category}
                      onChange={(e) => patch(d.key, { category: e.target.value })}
                      placeholder="קטגוריה"
                    />
                    <input
                      type="number"
                      className="border rounded px-2 py-1"
                      value={d.price}
                      onChange={(e) =>
                        patch(d.key, { price: Number(e.target.value) })
                      }
                      placeholder="מחיר ₪"
                    />
                    <input
                      className="border rounded px-2 py-1"
                      value={d.size}
                      onChange={(e) => patch(d.key, { size: e.target.value })}
                      placeholder="מידה (גלם)"
                    />
                    <input
                      className="border rounded px-2 py-1"
                      value={d.size_bucket ?? ""}
                      onChange={(e) =>
                        patch(d.key, { size_bucket: e.target.value })
                      }
                      placeholder="קבוצת מידה"
                    />
                    {hasCut(d.category, d.subcategory) && (
                      <>
                        <select
                          className="border rounded px-2 py-1"
                          value={d.cut ?? ""}
                          onChange={(e) =>
                            patch(d.key, { cut: e.target.value || null })
                          }
                        >
                          <option value="">גזרה —</option>
                          {CUT_OPTIONS.map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                        <select
                          className="border rounded px-2 py-1"
                          value={d.rise ?? ""}
                          onChange={(e) =>
                            patch(d.key, { rise: e.target.value || null })
                          }
                        >
                          <option value="">מותן —</option>
                          {RISE_OPTIONS.map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                    {hasTeeType(d.category, d.subcategory) && (
                      <select
                        className="border rounded px-2 py-1 col-span-2"
                        value={d.tee_type ?? ""}
                        onChange={(e) =>
                          patch(d.key, { tee_type: e.target.value || null })
                        }
                      >
                        <option value="">סוג חולצה —</option>
                        {TEE_TYPE_OPTIONS.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      className="border rounded px-2 py-1 col-span-2"
                      value={d.brand ?? ""}
                      onChange={(e) => patch(d.key, { brand: e.target.value })}
                      placeholder="מותג"
                    />
                    {d.price_note && (
                      <p
                        className="col-span-2 text-[11px] leading-snug"
                        style={{ color: "#6B6B6B" }}
                      >
                        💰 {d.price_note}
                        {d.price_confidence
                          ? ` · ביטחון תמחור: ${d.price_confidence}`
                          : ""}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {zoom && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          style={{ backgroundColor: "rgba(0,0,0,0.85)" }}
          onClick={() => setZoom(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={zoom}
            alt=""
            className="max-w-full max-h-full object-contain"
          />
          <button
            type="button"
            onClick={() => setZoom(null)}
            aria-label="סגור"
            className="absolute top-4 left-4 text-white text-2xl leading-none"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
