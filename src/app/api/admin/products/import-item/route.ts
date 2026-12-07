import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { readAndValidateImage, type ValidImage } from "@/lib/imageUpload";
import { SUBCATEGORIES } from "@/lib/utils";
import { deriveSizeBucket, LETTER_RANGE_BUCKETS } from "@/lib/sizeBucket";
import {
  CUT_OPTIONS,
  RISE_OPTIONS,
  TEE_TYPE_OPTIONS,
  hasCut,
  hasTeeType,
  snapCut,
  snapRise,
  snapTeeType,
} from "@/lib/garmentAttrs";
import { PRICING_SKILL, clampPrice } from "@/lib/pricingSkill";

// This route does NO image ML — it stores the raw photos and runs
// three Claude vision calls. Background removal + the #F8F8F8 gray is
// a separate, proven offline pass: scripts/fix-hanger-images.ts (run
// after import). @imgly is unusable inside a bundled Vercel function.
// nodejs runtime for the Supabase admin client. 300s (the project's
// plan allows it — same ceiling the FashAI route uses) gives headroom
// for the pricing call's retry loop (up to PRICE_ATTEMPTS × 60s) on
// top of the uploads + categorize/tag calls.
export const runtime = "nodejs";
export const maxDuration = 300;

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

function subcatTaxonomy(): string {
  const lines: string[] = [];
  for (const gender of ["women", "men"] as const) {
    for (const [category, items] of Object.entries(SUBCATEGORIES[gender])) {
      lines.push(
        `  ${gender} > ${category}: ${items.map((i) => `${i.value} (${i.label})`).join(", ")}`
      );
    }
  }
  return lines.join("\n");
}

// Categorize + a STARTING price estimate in one call (front photo).
// Price is explicitly a rough starting point — items import as
// `unlisted` and the admin reviews every price before publishing.
const CATEGORIZE_PROMPT = `You are a vintage clothing assistant for an Israeli second-hand shop. Given a photo of one garment, respond in JSON only:
{
  "garment_type": "top/bottom/skirt/dress/jacket/sweater/accessory",
  "subcategory": "exact subcategory slug from the taxonomy below, or null",
  "color_primary": "black/white/red/blue/green/yellow/pink/purple/orange/brown/beige/grey/multicolor",
  "color_secondary": null,
  "style_era": "y2k/90s/80s/70s/vintage/modern",
  "pattern": "solid/striped/floral/graphic/plaid/animal-print/tie-dye/other",
  "gender": "women/men",
  "brand_visible": "brand if clearly visible, else null",
  "cut": "ONLY for jeans/trousers (bottom_jeans, bottom_pants): leg shape, one of [${CUT_OPTIONS.join(", ")}], else null",
  "rise": "ONLY for jeans/trousers: waist height, one of [${RISE_OPTIONS.join(", ")}], else null",
  "tee_type": "ONLY for t-shirts (top_shirt, top_tshirt): one of [${TEE_TYPE_OPTIONS.join(", ")}], else null",
  "size_estimate": "rough size from the garment's visible proportions/cut, ALWAYS one of [${LETTER_RANGE_BUCKETS.join(", ")}] (used only when the tag has no size)",
  "suggested_title_he": "short natural Hebrew product title",
  "suggested_title_en": "short English title",
  "condition_notes": "visible wear/stains/damage, Hebrew, or empty string"
}

Subcategory taxonomy (gender > category: slug (label), ...):
${subcatTaxonomy()}

Rules:
- subcategory: exact slug only (e.g. "bottom_jeans"), must match the chosen (gender, garment_type); null if none fits.
- cut/rise: ONLY when subcategory is bottom_jeans or bottom_pants — pick the closest value from the list verbatim (Hebrew, exactly as written), else null. Estimate from the photo's silhouette.
- tee_type: ONLY when subcategory is top_shirt or top_tshirt — verbatim from the list, else null. "ממותג"=visible brand logo print, "אנימה"=anime/manga art, "גרפי"=other graphic/print, "חלק"=no print, "להקה"=band/music, "ספורט"=sports jersey, "וינטג׳"=clearly vintage single-stitch.
- size_estimate: always give your best letter-range guess from the garment's proportions (it is only used when the tag has no size; never null).
- style_era: best-effort from cut/wash/graphics; "modern" if no era cue.
Respond with JSON only, no markdown, no explanation. (Price is set by a
separate step — do NOT output a price here.)`;

const SIZE_TAG_PROMPT = `You read a photo of a clothing size/care tag (often faded, worn, handwritten, any language). Return JSON only:
{
  "raw_size": "the size EXACTLY as printed on the tag, verbatim (e.g. \\"W28 L32\\", \\"6 S/C\\", \\"M\\", \\"42\\"), or null if none visible",
  "brand": "brand exactly as printed, or null",
  "material": "fabric as a short Hebrew string (cotton→כותנה, polyester→פוליאסטר, wool→צמר, silk→משי, linen→פשתן, viscose→ויסקוזה, nylon→ניילון, elastane→אלסטן, leather→עור; keep percentages), or null",
  "confidence": "low | medium | high"
}
Do NOT normalize or convert the size — copy it verbatim. JSON only.`;

async function putBytes(
  bytes: ArrayBuffer | Buffer,
  contentType: string,
  ext: string
): Promise<string> {
  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { data, error } = await supabaseAdmin.storage
    .from("product-images")
    .upload(fileName, bytes, { contentType });
  if (error) throw error;
  return supabaseAdmin.storage.from("product-images").getPublicUrl(data.path)
    .data.publicUrl;
}

/** Tag photo — uploaded raw (it's only read by OCR, never shown). */
async function uploadImage(v: ValidImage): Promise<string> {
  const ext = v.file.name.split(".").pop() ?? "jpg";
  return putBytes(v.bytes, v.file.type, ext);
}

/**
 * Product photo (front/back) — stored RAW (original hanger
 * background). Background removal + #F8F8F8 gray is applied later by
 * scripts/fix-hanger-images.ts, which swaps the image URLs in place.
 */
async function uploadProductPhoto(v: ValidImage): Promise<string> {
  const ext = v.file.name.split(".").pop() ?? "jpg";
  return putBytes(v.bytes, v.file.type, ext);
}

function parseJson(text: string): Record<string, unknown> | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}

/**
 * POST /api/admin/products/import-item   (multipart: front, back, tag?)
 *
 * One item of the batch importer. Uploads the front+back (and optional
 * tag) photos to storage, runs Claude on the front (categorize +
 * starting price) and on the tag (verbatim size + brand + material),
 * derives the storefront size_bucket, and returns a draft the client
 * collects and later posts to /api/admin/products/bulk as `unlisted`.
 *
 * AI failures are non-fatal: the uploaded image URLs are still returned
 * so the admin can fill fields in by hand rather than lose the upload.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  try {
    const form = await req.formData();

    const front = await readAndValidateImage(form, "front");
    if (front instanceof NextResponse) return front;
    const back = await readAndValidateImage(form, "back");
    if (back instanceof NextResponse) return back;

    const rawTag = form.get("tag");
    const hasTag = rawTag instanceof File && rawTag.size > 0;
    let tag: ValidImage | null = null;
    if (hasTag) {
      const t = await readAndValidateImage(form, "tag");
      if (t instanceof NextResponse) return t;
      tag = t;
    }

    // Upload all photos first so AI failure never loses the upload work.
    // Front/back → bg-removed + gray automatically. Tag → raw (OCR).
    const [frontUrl, backUrl, tagUrl] = await Promise.all([
      uploadProductPhoto(front),
      uploadProductPhoto(back),
      tag ? uploadImage(tag) : Promise.resolve<string | null>(null),
    ]);

    // Categorize + price from the front photo.
    let cat: Record<string, unknown> | null = null;
    try {
      const r = await client.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 1024,
        system: CATEGORIZE_PROMPT,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: front.mediaType,
                  data: Buffer.from(front.bytes).toString("base64"),
                },
              },
              { type: "text", text: "Categorize and price this item." },
            ],
          },
        ],
      });
      cat = parseJson(r.content[0].type === "text" ? r.content[0].text : "");
    } catch (e) {
      console.error("[import-item] categorize failed:", e);
    }

    // Size/brand/material from the tag photo (if we have one).
    let tagRes: Record<string, unknown> | null = null;
    if (tag) {
      try {
        const r = await client.messages.create({
          // Sonnet, not Haiku: faded/worn vintage tags are where the
          // size/brand misses come from (ONE SIZE, wrong brand). This
          // is the highest-leverage accuracy upgrade. Cached system
          // prompt keeps the per-call cost reasonable across 206.
          model: "claude-sonnet-4-6",
          max_tokens: 400,
          system: [
            { type: "text", text: SIZE_TAG_PROMPT, cache_control: { type: "ephemeral" } },
          ],
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "image",
                  source: {
                    type: "base64",
                    media_type: tag.mediaType,
                    data: Buffer.from(tag.bytes).toString("base64"),
                  },
                },
                { type: "text", text: "Read this size tag." },
              ],
            },
          ],
        });
        tagRes = parseJson(r.content[0].type === "text" ? r.content[0].text : "");
      } catch (e) {
        console.error("[import-item] size-tag failed:", e);
      }
    }

    const category =
      (cat?.garment_type as string | undefined) ?? "";
    const subcategory = (cat?.subcategory as string | null) ?? null;
    const rawSize = (tagRes?.raw_size as string | null) ?? null;
    // Brand from the TAG first (most reliable), then the garment photo.
    const brand =
      (tagRes?.brand as string | null) ??
      (cat?.brand_visible as string | null) ??
      null;

    // ── Pricing step ──────────────────────────────────────────────
    // Dedicated call so it has the resolved brand (from the tag) +
    // category/era/condition. The skill is a CACHED system prompt —
    // across a 206-item run it's written once then served from cache,
    // keeping cost/latency down. Size is deliberately omitted (the
    // skill enforces "size is not a price driver"). Best-effort: a
    // pricing failure leaves price 0 for the admin to set in review.
    let priceIls = 0;
    let priceNote: string | null = null;
    let priceConfidence: string | null = null;
    const facts = [
      `Category/garment: ${category || "unknown"}`,
      `Subcategory: ${subcategory ?? "none"}`,
      `Brand: ${brand ?? "unknown"}`,
      `Era: ${(cat?.style_era as string) ?? "unknown"}`,
      `Material: ${(tagRes?.material as string | null) ?? "unknown"}`,
      `Condition notes: ${(cat?.condition_notes as string) || "none stated (assume Grade B excellent)"}`,
      `Color: ${(cat?.color_primary as string | null) ?? "unknown"}`,
      `Pattern: ${(cat?.pattern as string | null) ?? "unknown"}`,
      `Size: OMITTED — not a price driver per skill rule.`,
    ].join("\n");
    // Retry the pricing call until we actually get a usable price —
    // a timeout or an unparseable/0 response just runs again rather
    // than fabricating or flagging. Bounded to PRICE_ATTEMPTS so a
    // persistently broken item can't hang the function forever
    // (maxDuration gives headroom for the retries).
    const PRICE_ATTEMPTS = 4;
    for (let attempt = 1; attempt <= PRICE_ATTEMPTS; attempt++) {
      try {
        const pr = await client.messages.create(
          {
            model: "claude-sonnet-4-6",
            max_tokens: 300,
            system: [
              {
                type: "text",
                text: PRICING_SKILL,
                cache_control: { type: "ephemeral" },
              },
            ],
            messages: [
              {
                role: "user",
                content: `Price this item per the algorithm. Return the JSON contract only.\n\n${facts}`,
              },
            ],
          },
          { timeout: 60_000 }
        );
        const pjson = parseJson(
          pr.content[0].type === "text" ? pr.content[0].text : ""
        );
        // Clamp a VALID model price into the category band (guards
        // absurd output). 0 / NaN means "no usable price" → retry.
        priceIls = clampPrice(Number(pjson?.price_ils), category, subcategory);
        if (priceIls > 0) {
          priceNote = (pjson?.justification as string) ?? null;
          priceConfidence = (pjson?.confidence as string) ?? null;
          break;
        }
        console.warn(
          `[import-item] pricing attempt ${attempt}/${PRICE_ATTEMPTS}: no usable price, retrying`
        );
      } catch (e) {
        console.error(
          `[import-item] pricing attempt ${attempt}/${PRICE_ATTEMPTS} failed:`,
          e
        );
      }
    }
    // Only if every attempt failed — flag for manual pricing rather
    // than fabricate (publish is blocked while price<=0).
    if (priceIls <= 0) {
      priceNote =
        "התמחור האוטומטי לא החזיר מחיר אחרי כמה ניסיונות — קבע מחיר ידנית";
      priceConfidence = "Low";
    }

    // Size: prefer the verbatim tag size. If the tag has no size (no
    // tag photo, or unreadable), fall back to the AI's letter-range
    // estimate from the garment photo and flag it so the storefront
    // shows "מידה משוערת" + a WhatsApp note.
    const hasTagSize = !!rawSize && rawSize.trim().length > 0;
    const estRaw = (cat?.size_estimate as string | null) ?? null;
    const estimate = estRaw
      ? (LETTER_RANGE_BUCKETS as readonly string[]).find(
          (r) => r.toUpperCase() === estRaw.trim().toUpperCase()
        ) ?? null
      : null;
    const sizeEstimated = !hasTagSize && !!estimate;
    const sizeBucket = hasTagSize
      ? deriveSizeBucket(rawSize, category, subcategory)
      : estimate ?? deriveSizeBucket(rawSize, category, subcategory);

    const draft = {
      images: [frontUrl, backUrl],
      imageUrl: frontUrl,
      tagImageUrl: tagUrl,
      title_he: (cat?.suggested_title_he as string) ?? "",
      title_en: (cat?.suggested_title_en as string) ?? "",
      category,
      subcategory,
      color_primary: (cat?.color_primary as string | null) ?? null,
      style_era: (cat?.style_era as string | null) ?? null,
      gender: (cat?.gender as string) ?? "women",
      condition_notes: (cat?.condition_notes as string) ?? "",
      // Verbatim tag size for display; coarse bucket for the filter.
      // When estimated there is no verbatim size — only the bucket.
      size: hasTagSize ? (rawSize as string) : "",
      size_bucket: sizeBucket,
      size_estimated: sizeEstimated,
      // גזרה/מותן only on jeans/pants, סוג only on t-shirts; snap to
      // an exact option (the model occasionally paraphrases) and drop
      // anything the subcategory shouldn't carry.
      cut: hasCut(category, subcategory)
        ? snapCut(cat?.cut as string | null)
        : null,
      rise: hasCut(category, subcategory)
        ? snapRise(cat?.rise as string | null)
        : null,
      tee_type: hasTeeType(category, subcategory)
        ? snapTeeType(cat?.tee_type as string | null)
        : null,
      brand,
      material: (tagRes?.material as string | null) ?? null,
      // Skill-driven starting price (₪, rounded to 10). Reviewed
      // before publish — imported unlisted.
      price: priceIls,
      price_note: priceNote,
      price_confidence: priceConfidence,
      ai_confidence: (tagRes?.confidence as string) ?? null,
    };

    return NextResponse.json({ draft });
  } catch (err) {
    console.error("[import-item] error:", err);
    return NextResponse.json(
      { error: "Failed to import item" },
      { status: 500 }
    );
  }
}
