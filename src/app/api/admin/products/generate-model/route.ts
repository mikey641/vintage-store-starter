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
  TRYON_PROMPT,
  type Gender,
} from "@/lib/fashaiModelPool";

/**
 * POST /api/admin/products/generate-model
 *
 * Body (multipart/form-data):
 *   image:    File   — the flat-lay garment photo the admin just uploaded
 *   category: string — one of utils.CATEGORIES.value (top/bottom/skirt/...)
 *
 * Picks a random background-normalized model image from
 *   fashn-ai/women/shirts/modified-bg/  (or men's equivalent)
 *   fashn-ai/women/pants/modified-bg/
 *   fashn-ai/women/dresses/modified-bg/
 * and asks FashAI's product-to-model endpoint to composite the uploaded
 * garment onto that model. Response carries the FashAI CDN URL of the
 * generated image (valid for ~72 hours).
 *
 * Quality / 1k is locked in `lib/fashai.ts` so admins can't accidentally
 * burn extra credits. Each call costs ~3 credits.
 *
 * Why this lives behind the admin gate: FashAI credits cost real money
 * and the model pool is keyed off our own /fashn-ai folder. Public
 * exposure would let anyone burn through the account.
 */

// FashAI quality jobs commonly take 30–90s. Set the route timeout
// generously so polling doesn't get cut off mid-flight.
export const maxDuration = 300;

// Model-pool selection (bucketForCategory / pickRandomModel /
// fileToDataUri) + the try-on PROMPT now live in
// @/lib/fashaiModelPool so the batch-importer try-on route shares the
// exact same pairing logic.

function bufferToDataUri(buf: Buffer, mime: string): string {
  // Strip any "; charset=..." suffix the browser may send.
  const cleanMime = mime.split(";")[0].trim() || "image/jpeg";
  return `data:${cleanMime};base64,${buf.toString("base64")}`;
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }

  const image = formData.get("image");
  const category = formData.get("category");
  // gender is optional — defaults to "women" so the existing flow
  // keeps working without form-side changes.
  const rawGender = formData.get("gender");
  const gender: Gender = rawGender === "men" ? "men" : "women";

  if (!(image instanceof File)) {
    return NextResponse.json(
      { error: "image file is required" },
      { status: 400 },
    );
  }
  if (typeof category !== "string" || !category) {
    return NextResponse.json(
      { error: "category is required" },
      { status: 400 },
    );
  }

  const bucket = bucketForCategory(category);
  if (!bucket) {
    return NextResponse.json(
      {
        error: `אין תמונת מודל זמינה לקטגוריה "${category}" — בחרו קטגוריה נתמכת (חולצות/מכנסיים/חצאיות/שמלות/ג׳קטים/סוודרים)`,
      },
      { status: 400 },
    );
  }

  let modelPath: string;
  try {
    modelPath = pickRandomModel(bucket, gender);
  } catch (e) {
    console.error("[generate-model] pickRandomModel:", e);
    return NextResponse.json(
      { error: `Failed to pick model image: ${(e as Error).message}` },
      { status: 500 },
    );
  }

  const productBuf = Buffer.from(await image.arrayBuffer());
  // Cap at 8MB after base64 — keeps the FashAI request body sane.
  if (productBuf.length > 8 * 1024 * 1024) {
    return NextResponse.json(
      { error: "תמונת הפריט גדולה מדי (מקסימום 8MB)" },
      { status: 400 },
    );
  }

  const productDataUri = bufferToDataUri(productBuf, image.type);
  const modelDataUri = fileToDataUri(modelPath);

  try {
    const fashUrl = await productToModel({
      productImage: productDataUri,
      modelImage: modelDataUri,
      prompt: TRYON_PROMPT,
    });
    // FashAI's CDN doesn't expose CORS headers, so a browser-side
    // fetch(url) from the admin client gets blocked with "Load failed".
    // Download server-side, persist to Supabase Storage so the URL
    // survives FashAI's 72-hour CDN window, and also return the bytes
    // inline as a data URI for the single-product flow that converts
    // them straight to a File for re-upload.
    const imgRes = await fetch(fashUrl);
    if (!imgRes.ok) {
      throw new Error(`Failed to fetch generated image: ${imgRes.status}`);
    }
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const image = `data:image/jpeg;base64,${buf.toString("base64")}`;

    const fileName = `ai-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
    const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
      .from("product-images")
      .upload(fileName, buf, { contentType: "image/jpeg" });
    if (uploadError) throw uploadError;
    const { data: urlData } = supabaseAdmin.storage
      .from("product-images")
      .getPublicUrl(uploadData.path);

    return NextResponse.json({
      image,
      url: urlData.publicUrl,
      modelUsed: path.basename(modelPath),
      bucket,
    });
  } catch (e) {
    console.error("[generate-model] FashAI:", e);
    return NextResponse.json(
      { error: `שגיאה ביצירת תמונת מודל: ${(e as Error).message}` },
      { status: 502 },
    );
  }
}
