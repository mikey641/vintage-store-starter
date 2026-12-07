import "server-only";
import { NextResponse } from "next/server";

/**
 * Shared validation for the three admin image endpoints:
 *   - /api/admin/products/analyze  (upload + Claude categorize)
 *   - /api/admin/categorize         (Claude categorize only)
 *   - /api/admin/analyze-size-tag   (Claude vision size tag)
 *
 * All three accept an `image` field from a multipart form. This helper
 * enforces:
 *
 *   1. The field exists and is a real File (not an empty string).
 *   2. The file is non-empty.
 *   3. The MIME type is in a small allowlist — we only want web-safe
 *      raster formats that both Supabase storage and Claude Vision
 *      accept. Phones like to upload HEIC which breaks downstream, and
 *      accepting `application/pdf` or similar could let a curious admin
 *      stream a 200MB doc at our Anthropic quota.
 *   4. The file is <= MAX_IMAGE_BYTES (10 MB). Vintage shop photos are
 *      2–5 MB out of a phone; 10 MB is comfortable headroom. Above that
 *      it's either a mistake (raw HEIC) or abuse.
 *
 * Returns either the validated File (plus its arrayBuffer, since every
 * call site needs it) or a ready-to-return NextResponse error.
 */

const ALLOWED_TYPES = new Set<string>([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export type ValidImage = {
  file: File;
  bytes: ArrayBuffer;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
};

export async function readAndValidateImage(
  formData: FormData,
  field = "image"
): Promise<ValidImage | NextResponse> {
  const raw = formData.get(field);

  if (!(raw instanceof File) || raw.size === 0) {
    return NextResponse.json(
      { error: `No image provided (${field})` },
      { status: 400 }
    );
  }

  if (raw.size > MAX_IMAGE_BYTES) {
    return NextResponse.json(
      {
        error: `Image too large (max ${Math.floor(MAX_IMAGE_BYTES / 1024 / 1024)} MB)`,
      },
      { status: 413 }
    );
  }

  if (!ALLOWED_TYPES.has(raw.type)) {
    return NextResponse.json(
      {
        error:
          "Unsupported image type — use JPEG, PNG, or WebP",
      },
      { status: 415 }
    );
  }

  const bytes = await raw.arrayBuffer();
  return {
    file: raw,
    bytes,
    mediaType: raw.type as ValidImage["mediaType"],
  };
}
