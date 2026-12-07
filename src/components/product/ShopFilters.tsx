"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  CATEGORIES,
  COLORS,
  STYLE_ERAS,
  subcategoriesFor,
} from "@/lib/utils";
import {
  LETTER_SIZE_BUCKETS,
  LETTER_RANGE_BUCKETS,
  EU_SIZE_BUCKETS,
} from "@/lib/sizeBucket";
import {
  CUT_OPTIONS,
  RISE_OPTIONS,
  TEE_TYPE_OPTIONS,
} from "@/lib/garmentAttrs";

// The `size` URL param carries size_bucket values (the homepage query
// filters products.size_bucket), not raw tag strings. Unified scale:
// row 1 letters (+ ranges), row 2 EU numbers (+ one-size appended).
const LETTER_ROW = [...LETTER_SIZE_BUCKETS, ...LETTER_RANGE_BUCKETS];
const EU_ROW = [...EU_SIZE_BUCKETS, "ONE SIZE"];

interface ShopFiltersProps {
  activeFilters: {
    category?: string;
    subcategory?: string;
    size?: string;
    color?: string;
    gender?: string;
    era?: string;
    cut?: string;
    rise?: string;
    tee_type?: string;
    brand?: string;
    sort?: string;
  };
  basePath?: string;
  /** Distinct brand names for the brand-search autocomplete. */
  brands?: string[];
  hiddenCategories?: string[];
  hiddenSubcategories?: string[];
}

// Filters that support multiple selections — URL value is a comma-separated
// list (e.g. `category=top,bottom`). `sort` is single-value and excluded.
const MULTI_KEYS = new Set([
  "category",
  "subcategory",
  "size",
  "color",
  "gender",
  "era",
  "cut",
  "rise",
  "tee_type",
  "brand",
]);

function parseList(v?: string): string[] {
  return v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];
}

export default function ShopFilters({
  activeFilters,
  basePath = "/",
  brands = [],
  hiddenCategories = [],
  hiddenSubcategories = [],
}: ShopFiltersProps) {
  const router = useRouter();

  const hiddenCatSet = useMemo(() => new Set(hiddenCategories), [hiddenCategories]);
  const hiddenSubSet = useMemo(() => new Set(hiddenSubcategories), [hiddenSubcategories]);

  const visibleCategories = useMemo(
    () => CATEGORIES.filter((c) => !hiddenCatSet.has(c.value)),
    [hiddenCatSet]
  );

  const activeGender = parseList(activeFilters.gender)[0];
  const activeCategories = parseList(activeFilters.category);

  function updateParams(mutate: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(
      Object.fromEntries(
        Object.entries(activeFilters).filter(([, v]) => v !== undefined) as [string, string][]
      )
    );
    mutate(params);
    const qs = params.toString();
    router.push(qs ? `${basePath}?${qs}` : basePath, { scroll: false });
  }

  function toggleMulti(key: string, value: string) {
    updateParams((params) => {
      const current = parseList(params.get(key) ?? undefined);
      const next = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      if (next.length) params.set(key, next.join(","));
      else params.delete(key);
    });
  }

  function toggleCategory(value: string) {
    // Toggle the category and prune any now-orphaned subcategory selections.
    // Subcategory values are prefixed with `${category}_`, so we can filter
    // without re-reading the taxonomy here.
    const currentCats = parseList(activeFilters.category);
    const willRemove = currentCats.includes(value);
    updateParams((params) => {
      const nextCats = willRemove
        ? currentCats.filter((v) => v !== value)
        : [...currentCats, value];
      if (nextCats.length) params.set("category", nextCats.join(","));
      else params.delete("category");

      const currentSubs = parseList(params.get("subcategory") ?? undefined);
      const validPrefixes = nextCats.map((c) => `${c}_`);
      const nextSubs = currentSubs.filter((s) =>
        validPrefixes.some((p) => s.startsWith(p))
      );
      if (nextSubs.length) params.set("subcategory", nextSubs.join(","));
      else params.delete("subcategory");
    });
  }

  function isActive(key: string, value: string): boolean {
    if (MULTI_KEYS.has(key)) {
      return parseList(activeFilters[key as keyof typeof activeFilters]).includes(value);
    }
    return activeFilters[key as keyof typeof activeFilters] === value;
  }

  function clearAll() {
    router.push(basePath, { scroll: false });
  }

  const hasFilters = Object.values(activeFilters).some(Boolean);

  // Union of subcategories across all currently selected categories, scoped
  // to the active gender when one is set. Only rendered when at least one
  // category is selected.
  const visibleSubcategories = useMemo(() => {
    if (activeCategories.length === 0) return [];
    const seen = new Set<string>();
    const out: { value: string; label: string }[] = [];
    for (const cat of activeCategories) {
      if (hiddenCatSet.has(cat)) continue;
      for (const sub of subcategoriesFor(activeGender ?? "", cat)) {
        if (hiddenSubSet.has(sub.value)) continue;
        if (!seen.has(sub.value)) {
          seen.add(sub.value);
          out.push(sub);
        }
      }
    }
    return out;
  }, [activeCategories, activeGender, hiddenCatSet, hiddenSubSet]);

  return (
    <div className="space-y-6">
      {hasFilters && (
        <button
          onClick={clearAll}
          className="text-sm underline underline-offset-2 hover:text-black"
          style={{ color: "#6B6B6B", cursor: "pointer" }}
        >
          נקה פילטרים
        </button>
      )}

      {/* Gender */}
      <FilterSection title="מגדר">
        {[
          { value: "women", label: "נשים" },
          { value: "men", label: "גברים" },
        ].map((g) => (
          <FilterChip
            key={g.value}
            label={g.label}
            active={isActive("gender", g.value)}
            onClick={() => toggleMulti("gender", g.value)}
          />
        ))}
      </FilterSection>

      {/* Category */}
      <FilterSection title="קטגוריה">
        {visibleCategories.map((cat) => (
          <FilterChip
            key={cat.value}
            label={cat.label}
            active={isActive("category", cat.value)}
            onClick={() => toggleCategory(cat.value)}
          />
        ))}
      </FilterSection>

      {/* Subcategory — own section, only visible once a category is picked */}
      {visibleSubcategories.length > 0 && (
        <FilterSection title="תת-קטגוריה">
          {visibleSubcategories.map((sub) => (
            <FilterChip
              key={sub.value}
              label={sub.label}
              active={isActive("subcategory", sub.value)}
              onClick={() => toggleMulti("subcategory", sub.value)}
            />
          ))}
        </FilterSection>
      )}

      {/* גזרה + מותן — only for bottoms (jeans/pants). Mirrors how
         subcategory only shows once a category is picked. */}
      {activeCategories.includes("bottom") && (
        <>
          <FilterSection title="גזרה">
            {CUT_OPTIONS.map((o) => (
              <FilterChip
                key={o}
                label={o}
                active={isActive("cut", o)}
                onClick={() => toggleMulti("cut", o)}
              />
            ))}
          </FilterSection>
          <FilterSection title="מותן">
            {RISE_OPTIONS.map((o) => (
              <FilterChip
                key={o}
                label={o}
                active={isActive("rise", o)}
                onClick={() => toggleMulti("rise", o)}
              />
            ))}
          </FilterSection>
        </>
      )}

      {/* סוג — only for tops (t-shirts). */}
      {activeCategories.includes("top") && (
        <FilterSection title="סוג">
          {TEE_TYPE_OPTIONS.map((o) => (
            <FilterChip
              key={o}
              label={o}
              active={isActive("tee_type", o)}
              onClick={() => toggleMulti("tee_type", o)}
            />
          ))}
        </FilterSection>
      )}

      {/* Size — row 1: letters + letter ranges; row 2: EU numbers +
         one-size. Values are size_bucket (the unified filter scale);
         the product card still shows each item's verbatim tag size. */}
      <FilterSection title="מידה">
        <div className="w-full space-y-2">
          <div className="flex flex-wrap gap-1">
            {LETTER_ROW.map((size) => (
              <SizeChip
                key={size}
                size={size}
                active={isActive("size", size)}
                onClick={() => toggleMulti("size", size)}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {EU_ROW.map((size) => (
              <SizeChip
                key={size}
                size={size}
                active={isActive("size", size)}
                onClick={() => toggleMulti("size", size)}
              />
            ))}
          </div>
        </div>
      </FilterSection>

      {/* Color */}
      <FilterSection title="צבע">
        <div className="flex flex-wrap gap-2">
          {COLORS.map((color) => {
            const active = isActive("color", color.value);
            return (
              <button
                key={color.value}
                onClick={() => toggleMulti("color", color.value)}
                title={color.label}
                aria-label={color.label}
                className="w-7 h-7 rounded-full transition-transform hover:scale-110"
                style={{
                  background: color.hex,
                  border: `2px solid ${active ? "#000000" : "#ECECEC"}`,
                  boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)",
                  cursor: "pointer",
                }}
              />
            );
          })}
        </div>
      </FilterSection>

      {/* Era */}
      <FilterSection title="תקופה">
        {STYLE_ERAS.map((era) => (
          <FilterChip
            key={era.value}
            label={era.label}
            active={isActive("era", era.value)}
            onClick={() => toggleMulti("era", era.value)}
          />
        ))}
      </FilterSection>

      {/* Brand — search/autocomplete, not a wall of every brand. */}
      <BrandFilter
        brands={brands}
        selected={parseList(activeFilters.brand)}
        onToggle={(b) => toggleMulti("brand", b)}
      />
    </div>
  );
}

/** Brand search: type to autocomplete from the catalogue's distinct
 *  brands, click to add a highlighted chip, click a chip (✕) to remove.
 *  Multi-select — emits to the `brand` URL param via onToggle. */
function BrandFilter({
  brands,
  selected,
  onToggle,
}: {
  brands: string[];
  selected: string[];
  onToggle: (brand: string) => void;
}) {
  const [q, setQ] = useState("");

  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    return brands
      .filter(
        (b) => b.toLowerCase().includes(needle) && !selected.includes(b)
      )
      .slice(0, 8);
  }, [q, brands, selected]);

  if (brands.length === 0 && selected.length === 0) return null;

  return (
    <FilterSection title="מותג">
      <div className="w-full space-y-2">
        {selected.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selected.map((b) => (
              <button
                key={b}
                onClick={() => onToggle(b)}
                className="px-3 py-1.5 text-xs uppercase tracking-wider border transition-colors"
                style={{
                  borderColor: "#000000",
                  backgroundColor: "#000000",
                  color: "#FFFFFF",
                  cursor: "pointer",
                }}
                title="הסר מותג"
              >
                {b} ✕
              </button>
            ))}
          </div>
        )}
        <div className="relative w-full">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="חיפוש מותג…"
            className="w-full border px-3 py-1.5 text-xs"
            style={{ borderColor: "#000000" }}
          />
          {matches.length > 0 && (
            <div
              className="absolute z-10 mt-1 w-full border bg-white max-h-56 overflow-auto"
              style={{ borderColor: "#000000" }}
            >
              {matches.map((b) => (
                <button
                  key={b}
                  onClick={() => {
                    onToggle(b);
                    setQ("");
                  }}
                  className="block w-full text-right px-3 py-1.5 text-xs hover:bg-black hover:text-white transition-colors"
                  style={{ cursor: "pointer" }}
                >
                  {b}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </FilterSection>
  );
}

function FilterSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: "#6B6B6B" }}>
        {title}
      </h3>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function SizeChip({ size, active, onClick }: { size: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="px-2.5 py-1 text-xs uppercase tracking-wider border transition-colors"
      style={{
        borderColor: "#000000",
        backgroundColor: active ? "#000000" : "#FFFFFF",
        color: active ? "#FFFFFF" : "#000000",
        cursor: "pointer",
      }}
    >
      {size}
    </button>
  );
}

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="px-3 py-1.5 text-xs uppercase tracking-wider border transition-colors"
      style={{
        borderColor: "#000000",
        backgroundColor: active ? "#000000" : "#FFFFFF",
        color: active ? "#FFFFFF" : "#000000",
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );
}
