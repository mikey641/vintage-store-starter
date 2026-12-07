import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { requireAdmin } from "@/lib/requireAdmin";
import { readAndValidateImage } from "@/lib/imageUpload";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const SYSTEM_PROMPT = `You are a vintage clothing size-tag reader. You receive a photo of a care/size tag from a used garment. The tag may be faded, worn, stained, handwritten, or in any language.

Your job: extract the size, brand, and fabric/material.

SIZE — preserve what the tag actually shows. Do NOT convert between regions.
- If the tag shows a LETTER size ("XS", "S", "M", "L", "XL", "XXL"), return that letter. Map "SMALL"/"MEDIUM"/"LARGE" → "S"/"M"/"L".
- If the tag shows a NUMERIC size (e.g. "36", "38", "40", "42", "44", "46", "48", "50"), return that number as a STRING exactly as printed, e.g. "36". Do not translate it to a letter. If multiple numbers appear (e.g. "IT 42 / US 6"), prefer the EU/IT number, else the most prominent one.
- "FREE SIZE", "TAGLIA UNICA", "ONE SIZE", "TU" → "ONE-SIZE".
- If illegible or missing → "UNKNOWN".

CONFIDENCE:
- "high": tag is clear and unambiguous.
- "medium": tag is legible but partial or inferred.
- "low": faded/ambiguous/guessed.

BRAND: extract exactly as printed, or null.
MATERIAL: fabric composition as a short Hebrew string (e.g. "100% כותנה"). Translate: cotton→כותנה, polyester→פוליאסטר, wool→צמר, silk→משי, linen→פשתן, viscose/rayon→ויסקוזה, nylon→ניילון, acrylic→אקריל, elastane/spandex/lycra→אלסטן, leather→עור. Preserve percentages. null if none.

Respond in JSON ONLY. No explanation, no markdown, no preface. Schema:
{
  "raw_size": "exact text on the tag, or null",
  "normalized_size": "XS | S | M | L | XL | XXL | ONE-SIZE | 36 | 38 | 40 | 42 | 44 | 46 | 48 | 50 | UNKNOWN",
  "brand": "brand name or null",
  "material": "Hebrew material string or null",
  "confidence": "low | medium | high"
}`;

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
      model: "claude-haiku-4-5",
      max_tokens: 512,
      system: [
        {
          type: "text",
          text: SYSTEM_PROMPT,
          cache_control: { type: "ephemeral" },
        },
      ],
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
              text: "Read this size tag and return the JSON.",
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
    console.error("Size-tag analyze error:", err);
    return NextResponse.json({ error: "Failed to analyze size tag" }, { status: 500 });
  }
}
