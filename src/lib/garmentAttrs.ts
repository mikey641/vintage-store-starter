/**
 * Storefront filter attributes that aren't size:
 *   • cut       — גזרה: leg shape for bottoms (jeans / pants)
 *   • rise      — מותן: waist height for bottoms
 *   • tee_type  — סוג:  t-shirt type
 *
 * Same shape as sizeBucket.ts: fixed Hebrew value lists stored verbatim
 * in the product row (the value IS the display label, like size_bucket
 * stores "M"), exposed as `as const` arrays for the importer prompt,
 * the admin dropdowns, and the storefront filter chips. Which attribute
 * applies is decided by SUBCATEGORY so an item only ever gets the tags
 * that make sense for it.
 */

export const CUT_OPTIONS = [
  "סקיני",
  "ישר",
  "בוטקאט",
  "מתרחב",
  "ווייד-לג",
  "מאם",
  "בויפרנד",
  "סלים",
  "טייפרד",
  "באגי",
  "קרופ",
] as const;

export const RISE_OPTIONS = [
  "מותן נמוך",
  "מותן בינוני",
  "מותן גבוה",
] as const;

export const TEE_TYPE_OPTIONS = [
  "ממותג",
  "אנימה",
  "גרפי",
  "חלק",
  "להקה",
  "ספורט",
  "וינטג׳",
] as const;

export type CutOption = (typeof CUT_OPTIONS)[number];
export type RiseOption = (typeof RISE_OPTIONS)[number];
export type TeeTypeOption = (typeof TEE_TYPE_OPTIONS)[number];

/** English equivalents — used to describe the garment to FashAI so the
 *  generated model matches the actual fit/vibe (the stored values are
 *  Hebrew). */
export const CUT_EN: Record<string, string> = {
  "סקיני": "skinny",
  "ישר": "straight-leg",
  "בוטקאט": "bootcut",
  "מתרחב": "flared",
  "ווייד-לג": "wide-leg",
  "מאם": "mom-fit",
  "בויפרנד": "boyfriend-fit",
  "סלים": "slim",
  "טייפרד": "tapered",
  "באגי": "baggy",
  "קרופ": "cropped",
};

export const RISE_EN: Record<string, string> = {
  "מותן נמוך": "low-rise",
  "מותן בינוני": "mid-rise",
  "מותן גבוה": "high-rise",
};

/** "high-rise bootcut" / "skinny" / "" — an English fit phrase from the
 *  stored Hebrew cut/rise, for the FashAI prompt. */
export function fitPhraseEn(
  cut?: string | null,
  rise?: string | null
): string {
  return [RISE_EN[rise ?? ""], CUT_EN[cut ?? ""]]
    .filter(Boolean)
    .join(" ");
}

/** Subcategory slugs that carry גזרה + מותן (denim & non-denim trousers,
 *  women's and men's — not shorts/sweatpants). */
const CUT_SUBCATS = new Set(["bottom_jeans", "bottom_pants"]);
/** Subcategory slugs that carry סוג — the t-shirt rows. */
const TEE_TYPE_SUBCATS = new Set(["top_shirt", "top_tshirt"]);

export function hasCut(
  category?: string | null,
  subcategory?: string | null
): boolean {
  if (subcategory) return CUT_SUBCATS.has(subcategory);
  return (category ?? "").toLowerCase() === "bottom";
}

export function hasTeeType(
  category?: string | null,
  subcategory?: string | null
): boolean {
  if (subcategory) return TEE_TYPE_SUBCATS.has(subcategory);
  return (category ?? "").toLowerCase() === "top";
}

/** Normalize a free-form model/admin value to an exact option (or null).
 *  Trims, then case-insensitively matches; rejects anything not in the
 *  list so a stray value never pollutes the filter. */
function snap<T extends readonly string[]>(
  raw: string | null | undefined,
  options: T
): T[number] | null {
  if (!raw) return null;
  const v = raw.trim();
  return (options as readonly string[]).find((o) => o === v) ??
    (options as readonly string[]).find(
      (o) => o.toLowerCase() === v.toLowerCase()
    ) ??
    null;
}

export const snapCut = (v?: string | null) => snap(v, CUT_OPTIONS);
export const snapRise = (v?: string | null) => snap(v, RISE_OPTIONS);
export const snapTeeType = (v?: string | null) => snap(v, TEE_TYPE_OPTIONS);
