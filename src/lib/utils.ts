/** Format agorot → "₪XX" (whole shekels — store prices are round). */
export function formatPrice(agorot: number): string {
  return `₪${(agorot / 100).toFixed(0)}`;
}

/**
 * Format agorot keeping agorot precision: "₪12" for whole shekels,
 * "₪12.50" otherwise. Use anywhere a non-round amount is possible
 * (partial refunds, custom credits) so ₪0.50 doesn't render as "₪1".
 */
export function formatAgorot(agorot: number): string {
  const shekels = agorot / 100;
  return `₪${Number.isInteger(shekels) ? shekels.toFixed(0) : shekels.toFixed(2)}`;
}

/**
 * Sanitize a user-supplied search query before it enters a PostgREST
 * filter expression. We strip everything that isn't a letter, number,
 * space, or hyphen (letters include Hebrew via the Unicode `L` property).
 *
 * Why this matters: the homepage search builds a raw `or()` clause by
 * string-concatenating `q` into filter syntax:
 *
 *   or=(title_he.ilike.%<q>%,title_en.ilike.%<q>%,tags.cs.{<q>})
 *
 * PostgREST uses `,`, `(`, `)`, `.`, `{`, `}`, `:`, `\`, `*` and `%` as
 * syntactic characters. A hostile `q` can escape the `or` group and
 * bypass the `.eq("status", "available")` constraint, or inject filters
 * against other columns. Stripping those characters to the empty string
 * is the simplest robust mitigation — there's no legitimate search
 * value that needs punctuation, and Hebrew / English / numerals / a
 * dash for compound terms cover every real query.
 *
 * Also caps length at 64 chars so someone can't DOS us with a giant
 * regex pattern in ilike.
 */
export function sanitizeSearchQuery(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .slice(0, 64);
}

/** Slugify a Hebrew/English string for URLs */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\w\-]/g, "")
    .replace(/--+/g, "-")
    .trim();
}

export const SHIPPING_COST = 3500; // ₪35 in agorot

/**
 * Strip everything except digits. Accepts "050-123-4567", "050 123 4567",
 * "+972501234567", "050.123.4567", etc. — returns just the digits.
 */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  // Accept +972 / 00972 / 972 international prefix → convert to local 0-prefix
  if (digits.startsWith("972") && digits.length === 12) {
    return "0" + digits.slice(3);
  }
  return digits;
}

/**
 * Israeli mobile: 10 digits starting with 05 (050, 052, 053, 054, 055, 058, 059).
 * Takes an already-normalized (digits-only) phone.
 */
export function isValidIsraeliMobile(digits: string): boolean {
  return /^05\d{8}$/.test(digits);
}

/** "0501234567" → "050-123-4567" (display only, storage stays digits-only) */
export function formatIsraeliPhone(digits: string): string {
  if (!isValidIsraeliMobile(digits)) return digits;
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/** WhatsApp link with pre-filled message */
export function whatsappLink(message: string, phone = "972500000000"): string {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export const CATEGORIES = [
  { value: "top", label: "חולצות" },
  { value: "bottom", label: "מכנסיים" },
  { value: "skirt", label: "חצאיות" },
  { value: "dress", label: "שמלות" },
  { value: "jacket", label: "ג׳קטים ומעילים" },
  { value: "sweater", label: "סוודרים וסווטשירטים" },
  { value: "accessory", label: "אקססוריז" },
] as const;

// Subcategory taxonomy — canonical stable values stored in products.subcategory.
// Availability varies by gender + category (e.g. men's tops are different
// from women's tops).
export type GenderKey = "women" | "men";

type SubItem = { value: string; label: string };

// Per-gender category lists (used by the nav + the admin form to scope
// which categories are offered for which gender).
export const CATEGORIES_BY_GENDER: Record<GenderKey, readonly { value: string; label: string }[]> = {
  women: [
    { value: "top", label: "חולצות" },
    { value: "bottom", label: "מכנסיים" },
    { value: "dress", label: "שמלות" },
    { value: "skirt", label: "חצאיות" },
    { value: "jacket", label: "ג׳קטים ומעילים" },
    { value: "sweater", label: "סוודרים וסווטשירטים" },
    { value: "accessory", label: "אקססוריז" },
  ],
  men: [
    { value: "top", label: "חולצות" },
    { value: "bottom", label: "מכנסיים" },
    { value: "jacket", label: "ג׳קטים ומעילים" },
    { value: "sweater", label: "סוודרים וסווטשירטים" },
    { value: "accessory", label: "אקססוריז" },
  ],
} as const;

// (gender, category) → subcategory options. Keep values stable; labels can change.
export const SUBCATEGORIES: Record<GenderKey, Record<string, readonly SubItem[]>> = {
  women: {
    top: [
      { value: "top_shirt", label: "טופים" },
      { value: "top_tank", label: "גופיות" },
    ],
    bottom: [
      { value: "bottom_jeans", label: "ג׳ינס" },
      { value: "bottom_pants", label: "מכנסיים ארוכים" },
      { value: "bottom_shorts", label: "מכנסיים קצרים" },
      { value: "bottom_sweats", label: "מכנסי טרנינג" },
    ],
    dress: [
      { value: "dress_maxi", label: "מקסי" },
      { value: "dress_midi", label: "מידי" },
      { value: "dress_mini", label: "מיני" },
    ],
    skirt: [
      { value: "skirt_maxi", label: "מקסי" },
      { value: "skirt_midi", label: "מידי" },
      { value: "skirt_mini", label: "מיני" },
    ],
    jacket: [
      { value: "jacket_jacket", label: "ג׳קטים" },
      { value: "jacket_coat", label: "מעילים" },
    ],
    sweater: [
      { value: "sweater_sweatshirt", label: "סווטשירטים" },
      { value: "sweater_knit", label: "סוודרים וסריגים" },
      { value: "sweater_cardigan", label: "קרדיגנים" },
    ],
    accessory: [
      { value: "accessory_sunglasses", label: "משקפי שמש" },
      { value: "accessory_bags", label: "תיקים" },
      { value: "accessory_belts", label: "חגורות" },
      { value: "accessory_jewelry", label: "תכשיטים" },
    ],
  },
  men: {
    top: [
      { value: "top_tank", label: "גופיות" },
      { value: "top_tshirt", label: "טישירטים" },
      { value: "top_buttondown", label: "חולצות מכופתרות" },
      { value: "top_polo", label: "פולו" },
      { value: "top_sport", label: "חולצות ספורט" },
    ],
    bottom: [
      { value: "bottom_jeans", label: "ג׳ינסים" },
      { value: "bottom_shorts", label: "מכנסיים קצרים" },
      { value: "bottom_pants", label: "מכנסיים ארוכים" },
      { value: "bottom_sport", label: "מכנסי ספורט" },
      { value: "bottom_sweats", label: "מכנסי טרנינג" },
    ],
    jacket: [
      { value: "jacket_coat", label: "מעילים" },
      { value: "jacket_jacket", label: "ג׳קטים" },
    ],
    sweater: [
      { value: "sweater_sweatshirt", label: "סווטשירטים" },
      { value: "sweater_knit", label: "סוודרים וסריגים" },
      { value: "sweater_cardigan", label: "קרדיגנים" },
    ],
    accessory: [
      { value: "accessory_sunglasses", label: "משקפי שמש" },
      { value: "accessory_bags", label: "תיקים" },
      { value: "accessory_belts", label: "חגורות" },
      { value: "accessory_jewelry", label: "תכשיטים" },
    ],
  },
};

// Return subcategories available for a given gender+category. Unknown
// genders fall back to women's list — happens only for stale data
// since the admin form is now restricted to women/men.
export function subcategoriesFor(gender: string, category: string): SubItem[] {
  if (!category) return [];
  const g: GenderKey = gender === "men" ? "men" : "women";
  return [...(SUBCATEGORIES[g][category] ?? [])];
}

export const SIZES_LETTER = ["XS", "S", "M", "L", "XL", "ONE-SIZE"] as const;
export const SIZES_NUMERIC = ["32", "34", "36", "38", "40", "42", "44", "46", "48", "50"] as const;
// Full list (letters + numbers), used by the admin product forms. Shop
// filters render the two subsets as separate UI sections.
export const SIZES = [...SIZES_LETTER, ...SIZES_NUMERIC] as const;

export const COLORS = [
  { value: "black", label: "שחור", hex: "#000000" },
  { value: "white", label: "לבן", hex: "#FFFFFF" },
  { value: "red", label: "אדום", hex: "#E53E3E" },
  { value: "blue", label: "כחול", hex: "#3182CE" },
  { value: "green", label: "ירוק", hex: "#38A169" },
  { value: "yellow", label: "צהוב", hex: "#D69E2E" },
  { value: "pink", label: "ורוד", hex: "#ED64A6" },
  { value: "purple", label: "סגול", hex: "#805AD5" },
  { value: "orange", label: "כתום", hex: "#DD6B20" },
  { value: "brown", label: "חום", hex: "#744210" },
  { value: "beige", label: "בז׳", hex: "#E8D5B7" },
  { value: "grey", label: "אפור", hex: "#718096" },
  { value: "multicolor", label: "צבעוני", hex: "linear-gradient(to right, red, blue, green)" },
] as const;

export const STYLE_ERAS = [
  { value: "y2k", label: "Y2K" },
  { value: "90s", label: "שנות ה-90" },
  { value: "80s", label: "שנות ה-80" },
  { value: "70s", label: "שנות ה-70" },
  { value: "vintage", label: "וינטג׳" },
  { value: "modern", label: "מודרני" },
] as const;
