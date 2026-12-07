import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/admin/products/:id/restore-original
 *
 * Undo a bad background removal: point `images` back at the snapshot
 * fix-hanger-images.ts saved in `original_images`, and re-flag
 * `bg_removed = false` so a later run can try the cut-out again.
 * `original_images` itself is left intact (it holds the true raw URLs).
 */
export async function POST(req: NextRequest, { params }: RouteContext) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { id } = await params;

    const { data: row, error: readErr } = await supabaseAdmin
      .from("products")
      .select("original_images")
      .eq("id", id)
      .single();
    if (readErr || !row) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const originals = row.original_images as string[] | null;
    if (!Array.isArray(originals) || originals.length === 0) {
      return NextResponse.json(
        { error: "No original images saved for this product" },
        { status: 400 }
      );
    }

    const { error } = await supabaseAdmin
      .from("products")
      .update({ images: originals, bg_removed: false })
      .eq("id", id);
    if (error) throw error;

    return NextResponse.json({ ok: true, images: originals });
  } catch (err) {
    console.error("Restore original error:", err);
    return NextResponse.json(
      { error: "Failed to restore original images" },
      { status: 500 }
    );
  }
}
