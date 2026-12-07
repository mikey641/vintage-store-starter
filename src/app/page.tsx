import Link from "next/link";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import GenderCategoryNav from "@/components/layout/GenderCategoryNav";
import NewsletterSignup from "@/components/layout/NewsletterSignup";
import ProductCard from "@/components/product/ProductCard";
import ProductListTracker from "@/components/product/ProductListTracker";
import ShopFilters from "@/components/product/ShopFilters";
import FiltersPanel from "@/components/product/FiltersPanel";
import { supabase, PUBLIC_PRODUCT_COLUMNS } from "@/lib/supabase";
import { sanitizeSearchQuery } from "@/lib/utils";
import { getSiteSettings, type SiteSettings } from "@/lib/siteSettings";
import type { Product } from "@/lib/types";

interface HomePageProps {
  searchParams: Promise<{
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
    q?: string;
    min?: string;
    max?: string;
  }>;
}

async function getProducts(
  filters: Awaited<HomePageProps["searchParams"]>,
  settings: SiteSettings
): Promise<{ products: Product[]; count: number }> {
  let query = supabase
    .from("products")
    .select(PUBLIC_PRODUCT_COLUMNS, { count: "exact" })
    .eq("status", "available");

  // Admin can hide whole categories / subcategories from the public site.
  // We apply these as negative filters on the product query so the hidden
  // items never appear in the grid, regardless of what URL params are set.
  if (settings.hidden_categories.length) {
    query = query.not(
      "category",
      "in",
      `(${settings.hidden_categories.map((c) => `"${c}"`).join(",")})`
    );
  }
  if (settings.hidden_subcategories.length) {
    // Careful with NULLs: `NULL NOT IN (x, y)` is NULL (not TRUE) in
    // Postgres, so a plain `.not("subcategory","in",...)` would drop every
    // product whose subcategory is null. Emit an OR that explicitly keeps
    // rows where subcategory is null OR not in the hidden list.
    const list = settings.hidden_subcategories.map((s) => `"${s}"`).join(",");
    query = query.or(`subcategory.is.null,subcategory.not.in.(${list})`);
  }

  // Multi-select filters: URL carries comma-separated values (e.g.
  // `?category=top,bottom&size=M,L,38`). Empty/whitespace entries drop out.
  const toList = (v?: string) =>
    v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];

  const category = toList(filters.category);
  if (category.length) query = query.in("category", category);
  const subcategory = toList(filters.subcategory);
  if (subcategory.length) query = query.in("subcategory", subcategory);
  // Filter on the coarse size_bucket, not the raw `size` — raw is now a
  // verbatim vintage tag string ("32W 32L", "6 S/C") that no two items
  // share, so exact-match filtering on it never works. `size_bucket`
  // holds the shared XS–XXL / W## / ONE SIZE values the chips emit.
  const size = toList(filters.size);
  if (size.length) query = query.in("size_bucket", size);
  const color = toList(filters.color);
  if (color.length) query = query.in("color_primary", color);
  const gender = toList(filters.gender);
  if (gender.length) query = query.in("gender", gender);
  const era = toList(filters.era);
  if (era.length) query = query.in("style_era", era);
  const cut = toList(filters.cut);
  if (cut.length) query = query.in("cut", cut);
  const rise = toList(filters.rise);
  if (rise.length) query = query.in("rise", rise);
  const teeType = toList(filters.tee_type);
  if (teeType.length) query = query.in("tee_type", teeType);
  // Brand is now a multi-select of exact distinct values chosen from
  // the autocomplete (was a single ?brand= substring search). Free
  // text still goes through `q` below.
  const brand = toList(filters.brand);
  if (brand.length) query = query.in("brand", brand);
  if (filters.q) {
    // .or() takes a raw filter expression string, so any PostgREST
    // metacharacter here could break out of the `or(...)` group and
    // inject new filters. sanitizeSearchQuery strips everything that
    // isn't a letter/digit/space/hyphen and caps length.
    const q = sanitizeSearchQuery(filters.q);
    if (q) {
      query = query.or(
        `title_he.ilike.%${q}%,title_en.ilike.%${q}%,tags.cs.{${q}}`
      );
    }
  }
  if (filters.min) query = query.gte("price", parseInt(filters.min) * 100);
  if (filters.max) query = query.lte("price", parseInt(filters.max) * 100);

  const sort = filters.sort ?? "newest";
  if (sort === "newest") query = query.order("created_at", { ascending: false });
  if (sort === "price-asc") query = query.order("price", { ascending: true });
  if (sort === "price-desc") query = query.order("price", { ascending: false });

  const { data, count } = await query;
  return {
    products: (data as unknown as Product[] | null) ?? [],
    count: count ?? 0,
  };
}

/** Distinct, sorted brand names across available products — feeds the
 *  brand-search autocomplete in ShopFilters. Only the `brand` column is
 *  selected so this stays cheap even with the whole catalogue. */
async function getBrands(): Promise<string[]> {
  const { data } = await supabase
    .from("products")
    .select("brand")
    .eq("status", "available")
    .not("brand", "is", null);
  const set = new Set<string>();
  for (const r of (data as { brand: string | null }[] | null) ?? []) {
    const b = r.brand?.trim();
    if (b) set.add(b);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, "he"));
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const filters = await searchParams;
  const settings = await getSiteSettings();
  const [{ products, count }, brands] = await Promise.all([
    getProducts(filters, settings),
    getBrands(),
  ]);

  // GA list-name summarizes the active filter scope. Keeps list-based
  // Exploration reports readable (eg "shop:women:tops" vs "shop:all").
  const listName = [
    "shop",
    filters.gender ?? "all",
    filters.subcategory ?? filters.category ?? "all",
  ].join(":");

  return (
    <>
      <ProductListTracker products={products} listName={listName} />
      <Header />
      <main className="flex-1">
        {/* Gender nav with category dropdown */}
        <section
          className="py-5 border-b"
          style={{
            maxWidth: "110rem",
            margin: "0 auto",
            paddingLeft: "1.5rem",
            paddingRight: "1.5rem",
            borderColor: "#ECECEC",
          }}
        >
          <GenderCategoryNav
            hiddenCategories={settings.hidden_categories}
            hiddenSubcategories={settings.hidden_subcategories}
          />
        </section>

        {/* Shop */}
        <section
          id="shop"
          className="pb-16"
          style={{
            maxWidth: "110rem",
            margin: "0 auto",
            width: "100%",
            paddingLeft: "1.5rem",
            paddingRight: "1.5rem",
          }}
        >
          <div className="flex items-center justify-between mb-6">
            <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
              {filters.q ? `חיפוש: "${filters.q}"` : "כל הפריטים"}
            </h1>
            <span className="text-sm" style={{ color: "#6B6B6B" }}>
              {count} פריטים
            </span>
          </div>

          <div className="flex flex-col md:flex-row gap-6 md:gap-10">
            {/* Filters — collapsed on mobile, sidebar on desktop */}
            <FiltersPanel>
              <ShopFilters
                activeFilters={filters}
                basePath="/"
                brands={brands}
                hiddenCategories={settings.hidden_categories}
                hiddenSubcategories={settings.hidden_subcategories}
              />
            </FiltersPanel>

            {/* Grid */}
            <div className="flex-1">
              <SortBar currentSort={filters.sort} />

              {products.length === 0 ? (
                <div className="text-center py-20" style={{ color: "#6B6B6B" }}>
                  <p className="text-lg">לא נמצאו פריטים</p>
                  <p className="text-sm mt-2">נסו לשנות את הפילטרים</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-12 md:gap-x-10 md:gap-y-16 mt-4">
                  {products.map((p) => (
                    <ProductCard key={p.id} product={p} />
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Newsletter — minimal white */}
        <section
          className="py-16 px-4 border-t"
          style={{ borderColor: "#ECECEC" }}
        >
          <div className="text-center" style={{ maxWidth: "28rem", margin: "0 auto" }}>
            <h2
              className="text-xl font-bold mb-2 uppercase tracking-wider"
              style={{ fontFamily: "var(--font-syne)", color: "#000000" }}
            >
              הישארו מעודכנים
            </h2>
            <p className="text-sm mb-6" style={{ color: "#666666" }}>
              הירשמו לקבלת עדכונים על קולקציות חדשות
            </p>
            <NewsletterSignup />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}

function SortBar({ currentSort }: { currentSort?: string }) {
  const options = [
    { value: "newest", label: "חדש ביותר" },
    { value: "price-asc", label: "מחיר: נמוך לגבוה" },
    { value: "price-desc", label: "מחיר: גבוה לנמוך" },
  ];

  return (
    <div className="flex items-center gap-2 text-sm" style={{ color: "#000000" }}>
      <span>מיון:</span>
      {options.map((opt) => (
        <Link
          key={opt.value}
          href={`?sort=${opt.value}`}
          scroll={false}
          className={`px-3 py-1 rounded transition-colors ${
            (currentSort ?? "newest") === opt.value
              ? "text-white bg-black"
              : "hover:text-black"
          }`}
        >
          {opt.label}
        </Link>
      ))}
    </div>
  );
}
