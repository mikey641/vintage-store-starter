/**
 * Size bucketing for the storefront size filter — unified scale.
 *
 * The raw tag string is what we SHOW the customer (verbatim, stored in
 * `products.size`, e.g. "32W 32L", "6 S/C"). This derives the coarse,
 * filterable `size_bucket`:
 *
 *   - tag is a LETTER size  → keep the letter: XS / S / M / L / XL / XXL
 *     (or an explicit letter range from the tag → "S-M", "M-L", …)
 *   - anything ELSE (EU/IT number, US size, jeans waist) → translate to
 *     the nearest even EU number: "30","32",…,"50"
 *       · jeans waist → EU via waist + 10  (W28 → 38, W30 → 40)
 *       · US women's  → EU via US + 32     (US 6 → 38, US 8 → 40)
 *       · EU/IT tag    → snap to nearest even
 *   - tag explicitly states a numeric range ("38-40") → "38-40"
 *   - nothing / unreadable / one-size → "ONE SIZE"
 *
 * Deterministic on purpose — predictable across the whole catalogue.
 * Conversions are approximate (vintage sizing is inconsistent); the
 * verbatim tag still shows on the card so the customer sees the truth.
 */

const LETTER_CANON: Record<string, string> = {
  XXS: "XS",
  XS: "XS",
  S: "S",
  SMALL: "S",
  M: "M",
  MEDIUM: "M",
  L: "L",
  LARGE: "L",
  XL: "XL",
  "1XL": "XL",
  XXL: "XXL",
  "2XL": "XXL",
  XXXL: "XXL",
};

const LETTER_ORDER = ["XS", "S", "M", "L", "XL", "XXL"];

/** Clamp to 30–50 and snap to the nearest even EU size. */
function snapEU(n: number): string {
  const even = Math.min(50, Math.max(30, Math.round(n / 2) * 2));
  return String(even);
}

/** Women's jeans waist (inches) → EU. Standard chart ≈ waist + 10
 *  (W26→36, W28→38, W30→40, W32→42, W34→44, W36→46). */
function waistToEU(w: number): string {
  return snapEU(w + 10);
}

/** US women's numeric size → EU ≈ US + 32 (US4→36, US6→38, US8→40,
 *  US10→42, US12→44). */
function usWomensToEU(n: number): string {
  return snapEU(n + 32);
}

const BOTTOM_CATEGORIES = new Set([
  "bottom",
  "pants",
  "jeans",
  "trousers",
  "skirt",
  "shorts",
]);

function isBottom(category?: string | null, subcategory?: string | null): boolean {
  const c = (category ?? "").toLowerCase();
  const s = (subcategory ?? "").toLowerCase();
  if (BOTTOM_CATEGORIES.has(c) || BOTTOM_CATEGORIES.has(s)) return true;
  return /jean|pant|trouser|denim|skirt|short/.test(`${c} ${s}`);
}

/** Two letter tokens → canonical "A-B" range in size order. */
function letterRange(a: string, b: string): string | null {
  const ca = LETTER_CANON[a];
  const cb = LETTER_CANON[b];
  if (!ca || !cb || ca === cb) return ca ?? null;
  const ia = LETTER_ORDER.indexOf(ca);
  const ib = LETTER_ORDER.indexOf(cb);
  if (ia < 0 || ib < 0) return null;
  return ia < ib ? `${ca}-${cb}` : `${cb}-${ca}`;
}

/**
 * Derive the filter bucket. `category`/`subcategory` come from the AI
 * categorization; `rawSize` is the verbatim tag string.
 */
export function deriveSizeBucket(
  rawSize: string | null | undefined,
  category?: string | null,
  subcategory?: string | null
): string {
  const raw = (rawSize ?? "").trim().toUpperCase();
  if (!raw || raw === "UNKNOWN" || /ONE.?SIZE|FREE.?SIZE|TU\b|טאגלי/.test(raw)) {
    return "ONE SIZE";
  }

  // 1. Explicit letter RANGE on the tag ("S/M", "M-L", "XS\\S"). Must be
  //    a pure letter range (no leading digit — "6 S/C" is handled later
  //    as a US size, not a range).
  const lr = raw.match(
    /^\s*(XXS|XS|S|M|L|XL|XXL|XXXL|SMALL|MEDIUM|LARGE)\s*[-/\\]\s*(XXS|XS|S|M|L|XL|XXL|XXXL|SMALL|MEDIUM|LARGE)\s*$/
  );
  if (lr) {
    const r = letterRange(lr[1], lr[2]);
    if (r) return r;
  }

  // 2. Explicit NUMERIC range on the tag, e.g. "38-40" (hyphen only —
  //    "28x32" / "28/32" are jeans waist×inseam, handled as waist).
  const nr = raw.match(/^\s*(\d{2})\s*-\s*(\d{2})\s*$/);
  if (nr) {
    const a = parseInt(nr[1], 10);
    const b = parseInt(nr[2], 10);
    if (a >= 28 && b <= 54) {
      const sa = snapEU(a);
      const sb = snapEU(b);
      return sa === sb ? sa : `${sa}-${sb}`;
    }
  }

  // 3. Jeans waist signal from the string itself ("32W 32L", "W28 L32",
  //    "28x32", "28/32", "32W") — independent of AI category. Convert
  //    the waist to EU.
  const waistMatch =
    raw.match(/\bW\s*(\d{2})\b/) || // W32 / W 32
    raw.match(/\b(\d{2})\s*W\b/) || // 32W
    raw.match(/\b(\d{2})\s*[X/]\s*\d{2}\b/) || // 32X34 / 32/34
    raw.match(/\b(\d{2})\s*L\s*\d{2}\b/); // 32 L34
  if (waistMatch) {
    const w = parseInt(waistMatch[1], 10);
    if (w >= 20 && w <= 50) return waistToEU(w);
  }

  const bottom = isBottom(category, subcategory);

  // 4. Number + length/fit code: "6 S/C", "6S", "8 M", "24R", "0R",
  //    "4 Medium", "2 Petite". The trailing token is a LENGTH/FIT code,
  //    not a size letter — runs before the single-letter match so it
  //    isn't stolen as "S". Number is the size: ≤22 → US women's → EU;
  //    23–50 → waist → EU; >50 → fall through (e.g. "63 / M" → letter).
  const sizeCode = raw.match(
    /^\s*(\d{1,2})\s*[\s/]*(?:[SMLCRPT](?:\s*\/\s*[SMLCRPT])?|SHORT|MEDIUM|LONG|REGULAR|REG|PETITE|CURVY|TALL)\s*$/
  );
  if (sizeCode) {
    const n = parseInt(sizeCode[1], 10);
    if (n <= 50) return n >= 23 ? waistToEU(n) : usWomensToEU(n);
  }

  // 5. Bottom + a numeric size. ≥23 → waist inches; ≤22 → US women's.
  if (bottom) {
    const m = raw.match(/\b(\d{1,2})\b/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n >= 23 && n <= 50) return waistToEU(n);
      if (n >= 0 && n <= 22) return usWomensToEU(n);
    }
  }

  // 6. Single letter size ("S", "M", "XL", "MEDIUM"). Reached only when
  //    the tag isn't a number+code pattern, so a lone letter is a real
  //    size letter.
  const letterTok = raw.match(
    /\b(XXS|XS|S|M|L|XL|XXL|XXXL|1XL|2XL|SMALL|MEDIUM|LARGE)\b/
  );
  if (letterTok && LETTER_CANON[letterTok[1]]) {
    return LETTER_CANON[letterTok[1]];
  }

  // 7. Pure numeric, non-bottom → it's an EU/IT tag → snap to nearest
  //    even EU. (28–54 plausible women's range.)
  const num = raw.match(/\b(\d{2})\b/);
  if (num && !bottom) {
    const n = parseInt(num[1], 10);
    if (n >= 28 && n <= 54) return snapEU(n);
  }

  // Unmappable (foreign cm sizing, illegible, odd codes) → ONE SIZE so
  // the filter never lies. The verbatim size still shows on the card.
  return "ONE SIZE";
}

/** Buckets for building the storefront filter UI. */
export const LETTER_SIZE_BUCKETS = ["XS", "S", "M", "L", "XL", "XXL"] as const;

export const LETTER_RANGE_BUCKETS = [
  "XS-S",
  "S-M",
  "M-L",
  "L-XL",
  "XL-XXL",
] as const;

export const EU_SIZE_BUCKETS = [
  "30",
  "32",
  "34",
  "36",
  "38",
  "40",
  "42",
  "44",
  "46",
  "48",
  "50",
] as const;

export const SIZE_BUCKETS = [
  ...LETTER_SIZE_BUCKETS,
  ...LETTER_RANGE_BUCKETS,
  ...EU_SIZE_BUCKETS,
  "ONE SIZE",
] as const;
