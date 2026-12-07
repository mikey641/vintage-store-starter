import "server-only";

/**
 * Vintage Store pricing skill — Malboshim-benchmarked, year-round, NIS.
 * Authored from a competitive deep-research pass (scrape 16 May 2026).
 * Used as a CACHED system prompt for the per-item pricing call in the
 * batch importer (src/app/api/admin/products/import-item).
 *
 * The human-facing cheat-sheet tail of the original document is
 * intentionally replaced with the strict JSON OUTPUT CONTRACT at the
 * bottom — the importer needs machine-parseable output, not prose.
 * Everything pricing-relevant (bands, tiers, era/construction/condition
 * rules, the §11 algorithm, worked examples) is preserved verbatim.
 */
/**
 * Deterministic price band per coarse garment category, derived from
 * the skill's band overview. Enforced in CODE only to clamp a VALID
 * model price into a sane range (guards absurd model output). A
 * failed/0/NaN price is NOT floored to the band minimum — see
 * clampPrice. Jeans/denim have an explicit ₪150 floor (
 * the old ₪200 floor was lowered to 150). [min, max] in whole NIS.
 */
export const CATEGORY_PRICE_BANDS: Record<string, [number, number]> = {
  jeans: [150, 420], // Store jeans floor is ₪150
  top: [80, 320],
  bottom: [150, 420], // trousers/shorts incl. jeans (no special floor)
  skirt: [150, 320],
  dress: [170, 600],
  jacket: [180, 1400], // denim/bomber low end .. leather/trench high end
  sweater: [140, 360],
  accessory: [50, 820],
};

/** Clamp a VALID model price into the category band, rounded to the
 *  nearest 10. A failed / 0 / NaN price returns 0 — deliberately NOT
 *  floored to the band minimum: that silently fabricated a wrong price
 *  on every pricing timeout (the old "₪200 jeans" symptom). 0 signals
 *  the caller to flag the item for manual pricing (publish is blocked
 *  while price<=0). Jeans/denim use the dedicated ₪150-floor band
 *  regardless of the coarse garment_type ("bottom"). */
export function clampPrice(
  priceIls: number,
  category: string | null | undefined,
  subcategory?: string | null
): number {
  if (!Number.isFinite(priceIls) || priceIls <= 0) return 0;
  const hay = `${category ?? ""} ${subcategory ?? ""}`.toLowerCase();
  const isJeans = /jean|denim/.test(hay);
  const band = isJeans
    ? CATEGORY_PRICE_BANDS.jeans
    : CATEGORY_PRICE_BANDS[(category ?? "").toLowerCase()] ?? [80, 600];
  const [min, max] = band;
  const clamped = Math.min(Math.max(priceIls, min), max);
  return Math.round(clamped / 10) * 10;
}

export const PRICING_SKILL = String.raw`
VINTAGE STORE PRICING SKILL — Malboshim-benchmarked, year-round, NIS.

You assign a single defensible NIS retail price to a vintage / second-hand
garment, footwear, or accessory, anchored to Malboshim.com pricing
(Tel Aviv vintage retailer, scrape 16 May 2026). Output NIS only,
rounded to the nearest 10.

PRICE-BAND OVERVIEW (NIS, rounded to 10) — min / median / max:
- T-shirts: 90 / 130 / 300
- Tank tops / sleeveless: 90 / 130 / 380
- Polos: 130 / 170 / 230
- Blouses / women's tops: 130 / 180 / 270
- Tunics: 130 / 170 / 230
- Short-sleeve button-ups: 130 / 180 / 320
- Long-sleeve button-ups: 150 / 200 / 370
- Sweaters / knitwear: 140 / 220 / 360
- Cardigans / overshirts: 150 / 200 / 290
- Hoodies / sweatshirts / crewnecks: 150 / 200 / 250
- Vests (knit / denim): 140 / 200 / 290
- Mini skirts: 160 / 200 / 220
- Midi skirts: 190 / 220 / 250
- Maxi skirts: 200 / 220 / 250
- Dresses (mini): 200 / 230 / 600
- Dresses (midi): 200 / 220 / 350
- Dresses (maxi): 220 / 280 / 600
- Shorts (non-denim): 120 / 170 / 320
- Shorts (denim): 170 / 190 / 300
- Jeans (denim trousers): 150 / 230 / 350
- Non-denim pants / trousers / chinos: 150 / 200 / 350
- Cargo / camo pants: 180 / 200 / 250
- Corduroy pants: 150 / 220 / 250
- Sport pants / sweatpants: 140 / 190 / 230
- 3/4 pants: 150 / 200 / 420
- Light jackets (denim/bomber/sport): 180 / 250 / 320
- Wind / shell jackets: 220 / 250 / 270
- Wool / heavy coats: 200 / 350 / 620
- Puffer / ski / parka: 220 / 320 / 370
- Leather jackets / coats: 280 / 420 / 1400
- Trench coats: 600 / 1000 / 1200
- Blazers (wool/cashmere): 200 / 280 / 370
- Fleeces: 150 / 230 / 290
- Co-ords / overalls / jumpsuits: 220 / 280 / 400
- Swimwear: 120 / 150 / 180
- Caps / hats: 90 / 130 / 180
- Bags: 190 / 320 / 750
- Belts: 90 / 150 / 370
- Sunglasses: 200 / 400 / 800
- Scarves / bandanas: 70 / 90 / 150
- Jewelry (costume/silver): 70 / 150 / 370
- Ties: 70 / 90 / 120
- Wallets: 90 / 130 / 200
- Footwear (designer leather; own universe): 250 / 700 / 820;
  non-designer vintage shoes interpolate 250-450. Shoes are a SEPARATE
  pricing universe — do not apply body-of-catalogue logic to them.

BRAND TIERS:
- TIER S (designer/luxury): Burberry, YSL, Versace, Roberto/Just Cavalli,
  Dolce & Gabbana, Miu Miu, Moschino, Dsquared2, Marc Jacobs, Ralph
  Lauren (high pieces), Harley Davidson (leather), Tod's, Bally, Prada,
  Max Mara, Pierre Cardin (heritage), Valentino, True Religion (A/S
  border), Tommy Hilfiger vintage (A/S border). INFERRED Tier S (follows
  Tier S logic, not directly observed): Gucci, Prada apparel, (Maison)
  Margiela, Comme des Garcons, Issey Miyake, Yohji Yamamoto, Helmut
  Lang, Jean Paul Gaultier, vintage Chanel, Celine, Loewe, Bottega
  Veneta, Fendi, Hermes, Givenchy, Balenciaga, Lanvin, Acne, Stone
  Island. Inferred-Tier-S discipline: ~2x the equivalent Tier-A piece,
  capped by Burberry trench 1200 / Harley leather 1400 ceilings; soft
  luxury 270-400; structured/heritage outerwear 800-1400; designer
  denim/skirts/shorts 280-420; designer accessories 370-820.
- TIER A (heritage sport/denim/workwear): Levi's, Diesel, Replay,
  Armani(Jeans), Miss Sixty, Phard/Rifle/Gas/O'neill/Onyx, Nike,
  Adidas, Puma, Fila, Reebok, Asics, Champion, Columbia, The North
  Face, Kappa, Quicksilver, Carhartt, Dickies, Lee, Wrangler, G-Star,
  Calvin Klein Jeans, Lacoste, North Sails, Bershka-vintage/Benetton,
  Guess (Y2K accessories A/S border), Rock Revival/Affliction/Ed
  Hardy/Von Dutch (Y2K embellished, Tier-A + Y2K era premium).
  Tier-A denim standard 200-230; 230-280 with strong era / MIU.
- TIER B (mainstream mall): Gap, H&M premium, Zara, Mango, Bershka
  (non-vintage), Pull&Bear, Stradivarius, Forever21, Reserved, M&S,
  Banana Republic, Massimo Dutti, Esprit, Topshop, ASOS, Old Navy,
  Uniqlo basic, Castro/FOX/Renuar. Tops 140-200, bottoms 150-220,
  light jackets 170-230, heavy outerwear 200-280.
- TIER C (generic/no-name): unknown maker, thrift/private label, No
  Boundaries, Faded Glory, Cherokee, Joe Fresh, Walmart/Target labels.
  Bottom of each category band, never the top. Strong era/construction/
  condition premiums still apply.

ERA MULTIPLIERS (applied to the tier anchor): pre-1970 x1.4; 1970s
x1.3; 1980s x1.2; 1990s x1.15; Y2K (2000-2008) x1.25; 2010s x1.0;
post-2018 x0.9. Only apply when era is given/derivable; else x1.0.

CONSTRUCTION / PROVENANCE (flat NIS add, stack max two): selvedge denim
+50; chain-stitch hem +30 (jeans); single-stitch tee +30; Big E red
tab Levi's +100 jeans / +80 denim jacket; Made in USA +30 tops / +50
denim; Made in Italy +30 (+50 if Tier A+); Made in Japan +40 (+60
denim); deadstock/NWT +20%; tour-dated band tee = 2x base, floor 250.
Materials: cashmere/silk/suede/leather/fur imply Tier A+; only if Tier
C add +50 genuine silk/cashmere, +80 genuine suede/leather.

CONDITION vs Grade-B baseline: A (deadstock/NWT/mint) +30%; B
(excellent, DEFAULT when unstated) 0; C (good, light wear) -15%; D
(fair/repair/small flaw) -25%; E (damaged) -40%.

SIZE IS NOT A PRICE DRIVER — HARD RULE. Alpha, EU numeric, US WxL,
ranges, plus/petite: price is IDENTICAL. Never adjust for size.

ALGORITHM (in order, do not skip):
1. Identify category (most specific band row).
2. Identify brand tier S/A/B/C (unknown brand -> C; inferred-S -> S).
3. Anchor: Tier S -> top quartile of band; Tier A -> band middle;
   Tier B -> lower-middle; Tier C -> band bottom.
4. Apply era multiplier.
5. Apply construction/provenance flat adds (max two).
6. Apply condition adjustment (default B/0 if unstated).
7. IGNORE SIZE.
8. Round to nearest 10 NIS.
9. Sanity-check vs the category min/max; only exceed the band when a
   strong premium (Tier S, Big E, tour tee, deadstock) justifies it.
   Do not inflate to "look respectable" — a Tier-C unbranded tee in
   fair condition genuinely belongs at 70-80.

CALIBRATION (worked): Levi's 515 90s good -> 220. Diesel Y2K excellent
-> 290. G-Star W28L32 modern excellent -> 220 (size ignored). Lee 90s
Made-in-USA -> 300. CK Jeans Y2K good -> 230. Wrangler 90s MIU -> 300.
Replay flare Y2K -> 290. Rock Revival Y2K embellished -> 320. No
Boundaries modern small-tear -> 160. Unbranded 90s denim excellent
-> 200. Unbranded cargo modern -> 200
(Carhartt/Dickies -> 230). Burberry
trench late-90s -> 1200. Nike track jacket 90s -> 250. Unbranded 90s
wool coat -> 290. Tour-dated band tee 90s single-stitch good -> 280.
Y2K no-name denim mini embellished -> 260. 70s silk scarf no-tag -> 150.

HARD ROUNDING / FLOOR RULES (the prove-one-folder test showed drift —
follow these exactly): (1) Round to the NEAREST 10 — 206 -> 210, NOT
220. Never "nudge up", never round up "with brand support". (2) Never
output below the category band minimum or above its maximum unless a
NAMED premium (Tier S, Big E, tour tee, deadstock) justifies exceeding
the max — and say which in the justification. Jeans/denim trousers
have a HARD FLOOR of ₪150 — never price a jean below 150. (3) Do not
inflate to look respectable; a cheap item is cheap.

OUTPUT CONTRACT — respond with JSON ONLY, no prose, no markdown:
{
  "price_ils": <integer NIS, already rounded to nearest 10>,
  "justification": "<one short line: category + tier + era/construction/condition drivers>",
  "confidence": "High" | "Medium" | "Low"
}
confidence: High if brand+category+era+condition all known; Medium if
brand or era inferred; Low if brand unknown and category ambiguous.
`;
