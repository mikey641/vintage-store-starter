import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import type { Product } from "@/lib/types";
import ProductsTable from "./ProductsTable";

async function getProducts(): Promise<Product[]> {
  const { data } = await supabaseAdmin
    .from("products")
    .select("*")
    .order("created_at", { ascending: false });
  return data ?? [];
}

export default async function AdminProductsPage() {
  const products = await getProducts();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
          מוצרים ({products.length})
        </h1>
        <div className="flex gap-2">
          <Link
            href="/admin/products/bulk"
            className="px-5 py-2.5 text-sm font-semibold rounded-lg border"
            style={{ borderColor: "#ECECEC", cursor: "pointer" }}
          >
            העלאה מרובה
          </Link>
          <Link
            href="/admin/products/new"
            className="px-5 py-2.5 text-sm font-semibold rounded-lg"
            style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
          >
            + הוספת מוצר
          </Link>
        </div>
      </div>

      <p className="text-xs" style={{ color: "#6B6B6B" }}>
        לחצו פעמיים על שם, מחיר או מיקום לעריכה. בחרו מידה/קטגוריה מהתפריט. לחיצה על תמונה מציגה אותה מוגדלת.
      </p>

      <ProductsTable initialProducts={products} />
    </div>
  );
}
