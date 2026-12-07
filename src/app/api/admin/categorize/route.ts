import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { requireAdmin } from "@/lib/requireAdmin";
import { readAndValidateImage } from "@/lib/imageUpload";
import { SUBCATEGORIES } from "@/lib/utils";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Mirror of analyze/route.ts — keeps single-photo categorization aligned
// with the bulk pipeline so the subcategory slugs Claude returns are
// always valid against utils.SUBCATEGORIES.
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

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const formData = await req.formData();
    const validated = await readAndValidateImage(formData);
    if (validated instanceof NextResponse) return validated;
    const { bytes, mediaType } = validated;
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
              source: {
                type: "base64",
                media_type: mediaType,
                data: base64,
              },
            },
            {
              type: "text",
              text: "Categorize this vintage clothing item.",
            },
          ],
        },
      ],
    });

    const text = response.content[0].type === "text" ? response.content[0].text : "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("No JSON in response");

    const result = JSON.parse(jsonMatch[0]);
    return NextResponse.json(result);
  } catch (err) {
    console.error("Categorize error:", err);
    return NextResponse.json({ error: "Failed to categorize" }, { status: 500 });
  }
}
