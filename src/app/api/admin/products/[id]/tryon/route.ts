import "server-only";
import { NextRequest, NextResponse } from "next/server";
import * as path from "node:path";
import { requireAdmin } from "@/lib/requireAdmin";
import { productToModel } from "@/lib/fashai";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  bucketForCategory,
  pickRandomModel,
  fileToDataUri,
  buildTryonPrompt,
  type Gender,
} from "@/lib/fashaiModelPool";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/admin/products/:id/tryon
 *
 * FashAI product-to-model for one already-created product (the batch
 * importer calls this after publishing). Uses the product's current
 * front image as the garment, composites it onto a random model from
 * the matching pool, and PREPENDS the result as images[0] (the gray
 * flat-lays stay after it). Idempotent: a product whose images[0] is
 * already an "ai-" photo is skipped, so the importer can re-run.
 *
 * FASHAI_API_KEY comes from the Vercel env — there's no client key.
 * maxDuration 300: FashAI jobs run 30-90s and we poll.
 */
export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest, { params }: RouteContext) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  try {
    const { id } = await params;
    // ?force=1 regenerates even if a model photo already exists
    // (replaces it) — used by the admin "regenerate" button.
    const force = req.nextUrl.searchParams.get("force") === "1";

    const { data: product, error } = await supabaseAdmin
      .from("products")
      .select(
        "id, slug, images, category, gender, cut, rise, description_he, description_en"
      )
      .eq("id", id)
      .single();
    if (error || !product) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const images: string[] = product.images ?? [];
    if (images.length === 0) {
      return NextResponse.json(
        { skipped: true, reason: "no images" },
        { status: 200 }
      );
    }
    const isAi = (u: string) =>
      path.basename(u.split("?")[0]).startsWith("ai-");
    if (isAi(images[0]) && !force) {
      return NextResponse.json(
        { skipped: true, reason: "already has a model photo" },
        { status: 200 }
      );
    }
    // The garment to send FashAI must be a flat-lay, never an existing
    // ai- model photo (regenerating off a model photo degrades it).
    const garment = images.find((u) => !isAi(u));
    if (!garment) {
      return NextResponse.json(
        { skipped: true, reason: "no flat-lay image to use" },
        { status: 200 }
      );
    }

    const bucket = bucketForCategory(product.category ?? "");
    if (!bucket) {
      return NextResponse.json(
        { skipped: true, reason: `no model pool for "${product.category}"` },
        { status: 200 }
      );
    }
    const gender: Gender = product.gender === "men" ? "men" : "women";

    let modelPath: string;
    try {
      modelPath = pickRandomModel(bucket, gender);
    } catch (e) {
      return NextResponse.json(
        { error: `No model image: ${(e as Error).message}` },
        { status: 500 }
      );
    }

    // Model = a local pool image as a data URI. Prompt is enriched
    // with this garment's English description + cut/rise so the
    // generation matches the actual vibe.
    const fashUrl = await productToModel({
      productImage: garment,
      modelImage: fileToDataUri(modelPath),
      prompt: buildTryonPrompt({
        description: product.description_en || product.description_he,
        cut: product.cut,
        rise: product.rise,
      }),
    });

    const imgRes = await fetch(fashUrl);
    if (!imgRes.ok) {
      throw new Error(`fetch generated image: ${imgRes.status}`);
    }
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const fileName = `ai-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}.jpg`;
    const { data: up, error: upErr } = await supabaseAdmin.storage
      .from("product-images")
      .upload(fileName, buf, { contentType: "image/jpeg" });
    if (upErr) throw upErr;
    const aiUrl = supabaseAdmin.storage
      .from("product-images")
      .getPublicUrl(up.path).data.publicUrl;

    // Replace an existing model photo in place; otherwise prepend.
    const newImages = isAi(images[0])
      ? [aiUrl, ...images.slice(1)]
      : [aiUrl, ...images];
    const { error: updErr } = await supabaseAdmin
      .from("products")
      .update({ images: newImages })
      .eq("id", id);
    if (updErr) throw updErr;

    return NextResponse.json({
      ok: true,
      url: aiUrl,
      images: newImages,
      modelUsed: path.basename(modelPath),
    });
  } catch (e) {
    console.error("[tryon] FashAI:", e);
    return NextResponse.json(
      { error: `שגיאה ביצירת תמונת מודל: ${(e as Error).message}` },
      { status: 502 }
    );
  }
}
