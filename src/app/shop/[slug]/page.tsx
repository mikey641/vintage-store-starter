import { notFound } from "next/navigation";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import AddToCartButton from "@/components/product/AddToCartButton";
import ProductCard from "@/components/product/ProductCard";
import ProductViewTracker from "./ProductViewTracker";
import ProductGallery from "./ProductGallery";
import { supabase, PUBLIC_PRODUCT_COLUMNS } from "@/lib/supabase";
import { whatsappLink, COLORS, CATEGORIES, STYLE_ERAS } from "@/lib/utils";
import type { Product } from "@/lib/types";
import type { Metadata } from "next";

// Same bidi-isolated price formatter used on checkout/cart/order pages so
// "₪ 180.00" always renders LTR inside the RTL page.
const fmt = (agorot: number) => (
  <span
    className="inline-flex items-baseline gap-1 tabular-nums"
    style={{ unicodeBidi: "isolate", direction: "ltr" }}
  >
    <span>₪</span>
    <span>
      {(agorot / 100).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}
    </span>
  </span>
);

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

async function getProduct(slug: string): Promise<Product | null> {
  const { data } = await supabase
    .from("products")
    .select(PUBLIC_PRODUCT_COLUMNS)
    .eq("slug", slug)
    .single();
  return data as Product | null;
}

async function getRelated(product: Product): Promise<Product[]> {
  const { data } = await supabase
    .from("products")
    .select(PUBLIC_PRODUCT_COLUMNS)
    .eq("status", "available")
    .eq("category", product.category)
    .neq("id", product.id)
    .limit(4);
  return (data as Product[] | null) ?? [];
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug);
  if (!product) return { title: "פריט לא נמצא" };
  return {
    title: `${product.title_he} — Vintage Store`,
    description: product.description_he ?? `${product.title_he}, מידה ${product.size}`,
  };
}

const CONDITION_LABELS = { A: "Grade A — מצב מצוין", B: "Grade B — מצב טוב, עם סימני שימוש קלים" };

const COLOR_LABELS: Record<string, string> = Object.fromEntries(
  COLORS.map((c) => [c.value, c.label])
);
const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.value, c.label])
);
const ERA_LABELS: Record<string, string> = Object.fromEntries(
  STYLE_ERAS.map((e) => [e.value, e.label])
);

export default async function ProductPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const product = await getProduct(slug);
  if (!product) notFound();

  const related = await getRelated(product);
  const isSold = product.status === "sold";
  const isReserved = product.status === "reserved";
  const priceStr = `₪${(product.price / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const whatsappMsg = `היי! אני מתעניין/ת בפריט: ${product.title_he} (SKU: ${product.id.slice(0, 8)}) - ${priceStr}`;

  return (
    <>
      <ProductViewTracker product={product} />
      <Header />
      <main
        className="flex-1"
        style={{ maxWidth: "80rem", margin: "0 auto", padding: "2rem 1rem", width: "100%" }}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-16">
          {/* Images */}
          <ProductGallery images={product.images ?? []} alt={product.title_he} />


          {/* Details */}
          <div className="flex flex-col gap-5">
            <div>
              <p className="text-xs uppercase tracking-wider mb-1" style={{ color: "#6B6B6B" }}>
                {product.brand ?? CATEGORY_LABELS[product.category] ?? product.category}
              </p>
              <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
                {product.title_he}
              </h1>
              {product.title_en && (
                <p className="text-sm mt-1" style={{ color: "#6B6B6B" }}>{product.title_en}</p>
              )}
            </div>

            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold">{fmt(product.price)}</span>
            </div>

            {/* Meta */}
            <div className="grid grid-cols-2 gap-3 text-sm py-4 border-y" style={{ borderColor: "#ECECEC" }}>
              {product.size ? (
                <div>
                  <span className="block text-xs" style={{ color: "#6B6B6B" }}>מידה</span>
                  <span className="font-medium">{product.size}</span>
                </div>
              ) : product.size_estimated &&
                product.size_bucket &&
                product.size_bucket !== "ONE SIZE" ? (
                <div>
                  <span className="block text-xs" style={{ color: "#6B6B6B" }}>מידה משוערת</span>
                  <span className="font-medium">{product.size_bucket}</span>
                </div>
              ) : null}
              {product.color_primary && (
                <div>
                  <span className="block text-xs" style={{ color: "#6B6B6B" }}>צבע</span>
                  <span className="font-medium">{COLOR_LABELS[product.color_primary] ?? product.color_primary}</span>
                </div>
              )}
              {product.style_era && (
                <div>
                  <span className="block text-xs" style={{ color: "#6B6B6B" }}>תקופה</span>
                  <span className="font-medium">{ERA_LABELS[product.style_era] ?? product.style_era}</span>
                </div>
              )}
              {product.material && (
                <div>
                  <span className="block text-xs" style={{ color: "#6B6B6B" }}>חומר</span>
                  <span className="font-medium">{product.material}</span>
                </div>
              )}
              {product.brand && (
                <div>
                  <span className="block text-xs" style={{ color: "#6B6B6B" }}>מותג</span>
                  <span className="font-medium">{product.brand}</span>
                </div>
              )}
              {product.cut && (
                <div>
                  <span className="block text-xs" style={{ color: "#6B6B6B" }}>גזרה</span>
                  <span className="font-medium">{product.cut}</span>
                </div>
              )}
              {product.rise && (
                <div>
                  <span className="block text-xs" style={{ color: "#6B6B6B" }}>מותן</span>
                  <span className="font-medium">{product.rise}</span>
                </div>
              )}
              {product.tee_type && (
                <div>
                  <span className="block text-xs" style={{ color: "#6B6B6B" }}>סוג</span>
                  <span className="font-medium">{product.tee_type}</span>
                </div>
              )}
              <div>
                <span className="block text-xs" style={{ color: "#6B6B6B" }}>מצב</span>
                <span className="font-medium">{CONDITION_LABELS[product.condition]}</span>
              </div>
            </div>

            {/* Estimated-size disclaimer */}
            {!product.size && product.size_estimated && (
              <p className="text-xs" style={{ color: "#6B6B6B" }}>
                מידה משוערת — מומלץ לפנות אלינו בוואטסאפ לפרטים נוספים
              </p>
            )}

            {/* Condition notes */}
            {product.condition_notes && (
              <div className="text-sm p-3 rounded border" style={{ borderColor: "#ECECEC" }}>
                <span className="font-medium">הערות: </span>
                <span style={{ color: "#6B6B6B" }}>{product.condition_notes}</span>
              </div>
            )}

            {/* CTA */}
            {isSold ? (
              <div className="py-4 text-center rounded-lg font-semibold" style={{ backgroundColor: "#ECECEC", color: "#6B6B6B" }}>
                פריט זה נמכר
              </div>
            ) : isReserved ? (
              <div className="space-y-3">
                <div
                  className="py-4 px-4 text-center rounded-lg font-semibold text-sm"
                  style={{ backgroundColor: "#FFF4E5", color: "#8A5A00", border: "1px solid #F3D9A4" }}
                >
                  הפריט שמור כרגע עבור לקוח אחר — יהיה זמין שוב בתוך מספר דקות אם התשלום לא יושלם
                </div>
                <a
                  href={whatsappLink(whatsappMsg)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 w-full py-3 border rounded-lg text-sm font-medium transition-colors hover:bg-[#FAFAFA]"
                  style={{ borderColor: "#ECECEC" }}
                >
                  שאלה על הפריט? WhatsApp
                </a>
              </div>
            ) : (
              <div className="space-y-3">
                <AddToCartButton product={product} />
                <a
                  href={whatsappLink(whatsappMsg)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 w-full py-3 border rounded-lg text-sm font-medium transition-colors hover:bg-[#FAFAFA]"
                  style={{ borderColor: "#ECECEC" }}
                >
                  שאלה על הפריט? WhatsApp
                </a>
              </div>
            )}

            {/* Shipping */}
            <div className="text-xs space-y-1 pt-2" style={{ color: "#6B6B6B" }}>
              <p>משלוח ₪35 • 5-7 ימי עסקים</p>
              <p className="opacity-60">SKU: {product.id.slice(0, 8).toUpperCase()}</p>
            </div>
          </div>
        </div>

        {/* Related */}
        {related.length > 0 && (
          <section className="mt-16">
            <h2 className="text-xl font-bold mb-6" style={{ fontFamily: "var(--font-syne)" }}>
              אולי גם תאהב/י
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {related.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
