import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { slugify } from "@/lib/utils";

// Upload a single File to Supabase Storage and return its public URL.
async function uploadOne(file: File): Promise<string> {
  const ext = file.name.split(".").pop() ?? "jpg";
  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const bytes = await file.arrayBuffer();

  const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
    .from("product-images")
    .upload(fileName, bytes, { contentType: file.type });

  if (uploadError) throw uploadError;

  const { data: urlData } = supabaseAdmin.storage
    .from("product-images")
    .getPublicUrl(uploadData.path);

  return urlData.publicUrl;
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const formData = await req.formData();

    // The admin form sends image_main + (optionally) image_alt — when an
    // AI try-on photo was generated, it lives in image_main and the
    // original hanger shot lives in image_alt. Older callers (e.g. a
    // pre-multi-image bulk path) still pass a single `image` field; map
    // that to image_main for backwards compatibility.
    const mainFile =
      (formData.get("image_main") as File | null) ??
      (formData.get("image") as File | null);
    const altFile = formData.get("image_alt") as File | null;

    const imageUrls: string[] = [];
    if (mainFile && mainFile.size > 0) {
      imageUrls.push(await uploadOne(mainFile));
    }
    if (altFile && altFile.size > 0) {
      imageUrls.push(await uploadOne(altFile));
    }

    const title_he = formData.get("title_he") as string;
    const title_en = formData.get("title_en") as string;
    const priceStr = formData.get("price") as string;

    if (!title_he || !priceStr) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const slugBase = formData.get("slug") as string || slugify(title_he);
    const slug = `${slugBase}-${Date.now().toString(36)}`;

    const { data, error } = await supabaseAdmin
      .from("products")
      .insert({
        slug,
        title_he,
        title_en: title_en || null,
        description_he: formData.get("description_he") || null,
        price: Math.round(parseFloat(priceStr) * 100), // ₪ → agorot
        category: formData.get("category") as string,
        subcategory: formData.get("subcategory") || null,
        size: formData.get("size") || null,
        color_primary: formData.get("color_primary") || null,
        brand: formData.get("brand") || null,
        material: formData.get("material") || null,
        gender: formData.get("gender") || "women",
        style_era: formData.get("style_era") || null,
        condition: formData.get("condition") || "A",
        condition_notes: formData.get("condition_notes") || null,
        storage_location: formData.get("storage_location") || null,
        images: imageUrls,
        status: "available",
      })
      .select()
      .single();

    if (error) throw error;
    return NextResponse.json({ id: data.id }, { status: 201 });
  } catch (err) {
    console.error("Product upload error:", err);
    return NextResponse.json({ error: "Failed to save product" }, { status: 500 });
  }
}
