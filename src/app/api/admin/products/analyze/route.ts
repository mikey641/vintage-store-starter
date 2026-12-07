import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { readAndValidateImage } from "@/lib/imageUpload";
import { SUBCATEGORIES } from "@/lib/utils";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Serialize the real (gender, category) → subcategory taxonomy into the
// prompt so Claude returns a slug the admin form can actually select.
// Kept as a function so adding a new subcategory to utils.ts flows through
// without touching this file.
function subcategoryTaxonomyForPrompt(): string {
  const lines: string[] = [];
  for (const gender of ["women", "men"] as const) {
    for (const [category, items] of Object.entries(SUBCATEGORIES[gender])) {
      const entries = items.map((i) => `${i.value} (${i.label})`).join(", ");
      lines.push(`  ${gender} > ${category}: ${entries}`);
    }
  }
  return lines.join("\n");
}

const SYSTEM_PROMPT = `You are a vintage clothing categorization assistant. Given a photo of a clothing item, respond in JSON only with:
{
  "garment_type": "top/bottom/skirt/dress/jacket/sweater/accessory",
  "subcategory": "one of the subcategory slugs from the taxonomy below, or null if none fits",
  "color_primary": "black/white/red/blue/green/yellow/pink/purple/orange/brown/beige/grey/multicolor",
  "color_secondary": null,
  "style_era": "y2k/90s/80s/70s/vintage/modern",
  "pattern": "solid/striped/floral/graphic/plaid/animal-print/tie-dye/other",
  "gender": "women/men",
  "brand_visible": null,
  "suggested_title_he": "Hebrew title for the item",
  "suggested_title_en": "English title for the item",
  "condition_notes": "any visible wear, stains, or damage noted"
}

Subcategory taxonomy (format: gender > category: slug1 (label), slug2 (label), ...):
${subcategoryTaxonomyForPrompt()}

Rules for subcategory:
- Return the exact slug (e.g. "top_tank", "bottom_jeans", "dress_mini"), NOT the Hebrew label.
- The slug must belong to the (gender, garment_type) bucket you chose above.
- If no subcategory fits (or the garment is an accessory you can't place), return null.

Respond with JSON only. No explanation.`;

/**
 * POST /api/admin/products/analyze
 *
 * One-shot endpoint used by the bulk upload page: take a single image,
 * upload it to Supabase storage, then run Claude Vision over it and return
 * both the public URL and the AI categorization in one response. Keeps the
 * bulk UI simple — client fires one request per file with small concurrency.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const formData = await req.formData();
    const validated = await readAndValidateImage(formData);
    if (validated instanceof NextResponse) return validated;
    const { file: imageFile, bytes, mediaType } = validated;

    // Upload to storage first so the frontend has a stable URL it can
    // attach to the draft regardless of what happens with AI.
    const ext = imageFile.name.split(".").pop() ?? "jpg";
    const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
      .from("product-images")
      .upload(fileName, bytes, { contentType: imageFile.type });
    if (uploadError) throw uploadError;

    const { data: urlData } = supabaseAdmin.storage
      .from("product-images")
      .getPublicUrl(uploadData.path);
    const imageUrl = urlData.publicUrl;

    // Run AI categorization. If this fails we still return the uploaded
    // image URL so the user can fill in fields manually in the UI instead
    // of losing the upload work.
    let ai: Record<string, unknown> | null = null;
    try {
      const base64 = Buffer.from(bytes).toString("base64");

      const response = await client.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: { type: "base64", media_type: mediaType, data: base64 },
              },
              { type: "text", text: "Categorize this vintage clothing item." },
            ],
          },
        ],
      });

      const text = response.content[0].type === "text" ? response.content[0].text : "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) ai = JSON.parse(jsonMatch[0]);
    } catch (aiErr) {
      console.error("AI categorize failed (image still uploaded):", aiErr);
    }

    return NextResponse.json({ imageUrl, ai });
  } catch (err) {
    console.error("Analyze error:", err);
    return NextResponse.json({ error: "Failed to analyze" }, { status: 500 });
  }
}
