import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, { params }: RouteContext) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  const { data, error } = await supabaseAdmin
    .from("products")
    .select("*")
    .eq("id", id)
    .single();
  if (error || !data) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(data);
}

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { id } = await params;
    const formData = await req.formData();

    // Optional new image upload — if present, prepend to the existing images array
    const imageFile = formData.get("image");
    let newImageUrl: string | null = null;
    if (imageFile instanceof File && imageFile.size > 0) {
      const ext = imageFile.name.split(".").pop() ?? "jpg";
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const bytes = await imageFile.arrayBuffer();

      const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
        .from("product-images")
        .upload(fileName, bytes, { contentType: imageFile.type });
      if (uploadError) throw uploadError;

      const { data: urlData } = supabaseAdmin.storage
        .from("product-images")
        .getPublicUrl(uploadData.path);
      newImageUrl = urlData.publicUrl;
    }

    const title_he = formData.get("title_he") as string;
    const priceStr = formData.get("price") as string;

    if (!title_he || !priceStr) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const updates: Record<string, unknown> = {
      title_he,
      title_en: (formData.get("title_en") as string) || null,
      description_he: (formData.get("description_he") as string) || null,
      // Price in the form is shekels; store as agorot
      price: Math.round(parseFloat(priceStr) * 100),
      category: formData.get("category") as string,
      subcategory: (formData.get("subcategory") as string) || null,
      size: (formData.get("size") as string) || null,
      size_bucket: (formData.get("size_bucket") as string) || null,
      color_primary: (formData.get("color_primary") as string) || null,
      brand: (formData.get("brand") as string) || null,
      material: (formData.get("material") as string) || null,
      gender: (formData.get("gender") as string) || "women",
      style_era: (formData.get("style_era") as string) || null,
      condition: (formData.get("condition") as string) || "A",
      condition_notes: (formData.get("condition_notes") as string) || null,
      storage_location: (formData.get("storage_location") as string) || null,
      status: (formData.get("status") as string) || "available",
    };

    // Admin-managed filter tags / flags: only touch them when the
    // request actually carried the field (the inline ProductsTable
    // sends them; the full edit-page form doesn't) — otherwise a
    // normal edit there would silently wipe these.
    if (formData.has("cut"))
      updates.cut = (formData.get("cut") as string) || null;
    if (formData.has("rise"))
      updates.rise = (formData.get("rise") as string) || null;
    if (formData.has("tee_type"))
      updates.tee_type = (formData.get("tee_type") as string) || null;
    if (formData.has("size_estimated"))
      updates.size_estimated =
        (formData.get("size_estimated") as string) === "true";

    if (newImageUrl) {
      const { data: existing } = await supabaseAdmin
        .from("products")
        .select("images")
        .eq("id", id)
        .single();
      const existingImages: string[] = existing?.images ?? [];
      updates.images = [newImageUrl, ...existingImages];
    }

    const { error } = await supabaseAdmin.from("products").update(updates).eq("id", id);
    if (error) throw error;

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Product update error:", err);
    return NextResponse.json({ error: "Failed to update product" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: RouteContext) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { id } = await params;
    const { error } = await supabaseAdmin.from("products").delete().eq("id", id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Product delete error:", err);
    return NextResponse.json({ error: "Failed to delete product" }, { status: 500 });
  }
}
