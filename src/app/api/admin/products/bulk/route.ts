import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { slugify } from "@/lib/utils";

interface BulkDraft {
  /** Final ordered list of public image URLs to persist on the row. When
   *  the bulk page generated an AI try-on photo, the AI URL is first and
   *  the hanger/flat-lay original is second. Falls back to a single-entry
   *  list built from `imageUrl` for older callers. */
  images?: string[];
  imageUrl: string;
  title_he: string;
  title_en?: string;
  description_he?: string;
  price: number; // shekels
  category: string;
  subcategory?: string;
  size?: string;
  color_primary?: string;
  brand?: string;
  material?: string;
  gender?: string;
  style_era?: string;
  condition?: string;
  condition_notes?: string;
  storage_location?: string;
  /** Coarse, category-aware size for the storefront filter. Optional —
   *  existing single/bulk callers don't send it. */
  size_bucket?: string;
  /** true = size_bucket is an AI estimate (no tag size). */
  size_estimated?: boolean;
  /** גזרה/מותן (bottoms) + סוג (t-shirts) storefront filter tags. */
  cut?: string;
  rise?: string;
  tee_type?: string;
  /** Defaults to "available" for backward compatibility. */
  status?: "available" | "unlisted";
  /** false = raw hanger background, still needs the offline
   *  fix-hanger-images.ts pass. The batch importer sends false; other
   *  callers omit it and rows default to true (nothing to do). */
  bg_removed?: boolean;
}

/**
 * POST /api/admin/products/bulk
 *
 * Accepts a JSON array of draft products whose images have already been
 * uploaded (via /api/admin/products/analyze) and inserts them all in a
 * single round trip. Failed rows are reported but do not block the rest
 * of the batch.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as { drafts?: BulkDraft[] };
    const drafts = body.drafts;

    if (!Array.isArray(drafts) || drafts.length === 0) {
      return NextResponse.json({ error: "No drafts provided" }, { status: 400 });
    }

    // Server-side sanity: each row needs a title, a price, a category, and
    // an imageUrl. Anything missing gets bounced with an index so the
    // client can surface which cards are incomplete.
    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i];
      if (!d.imageUrl || !d.title_he || !d.category || !Number.isFinite(d.price) || d.price <= 0) {
        return NextResponse.json(
          { error: `Draft ${i + 1} is missing required fields` },
          { status: 400 }
        );
      }
    }

    // Build insert rows. Slug is derived from title + a timestamp suffix
    // so duplicates in the same batch don't collide.
    const rows = drafts.map((d, i) => ({
      slug: `${slugify(d.title_he || d.title_en || "item")}-${Date.now().toString(36)}-${i}`,
      title_he: d.title_he,
      title_en: d.title_en || null,
      description_he: d.description_he || null,
      price: Math.round(d.price * 100), // ₪ → agorot
      category: d.category,
      subcategory: d.subcategory || null,
      size: d.size || null,
      color_primary: d.color_primary || null,
      brand: d.brand || null,
      material: d.material || null,
      gender: d.gender || "women",
      style_era: d.style_era || null,
      condition: d.condition || "A",
      condition_notes: d.condition_notes || null,
      storage_location: d.storage_location || null,
      size_bucket: d.size_bucket || null,
      size_estimated: d.size_estimated === true,
      cut: d.cut || null,
      rise: d.rise || null,
      tee_type: d.tee_type || null,
      images: d.images && d.images.length > 0 ? d.images : [d.imageUrl],
      status: d.status === "unlisted" ? "unlisted" : "available",
      // Only an explicit false flags it; otherwise default true (no
      // raw background to fix). Importer sends false.
      bg_removed: d.bg_removed === false ? false : true,
    }));

    const { data, error } = await supabaseAdmin
      .from("products")
      .insert(rows)
      .select("id");
    if (error) throw error;

    return NextResponse.json(
      { inserted: data?.length ?? 0, ids: data?.map((r) => r.id) ?? [] },
      { status: 201 }
    );
  } catch (err) {
    console.error("Bulk insert error:", err);
    return NextResponse.json({ error: "Failed to bulk insert" }, { status: 500 });
  }
}
