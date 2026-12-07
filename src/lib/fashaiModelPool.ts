import "server-only";
import * as fs from "node:fs";
import * as path from "node:path";
import { fitPhraseEn } from "@/lib/garmentAttrs";

/**
 * Model-pool selection for FashAI product-to-model, shared by the
 * admin generate-model route and the batch-importer try-on route so
 * the pairing logic has one source of truth.
 *
 * Pools live at fashn-ai/{women,men}/{shirts,pants,dresses}/modified-bg/.
 * Upper-body items use the shirt pool, lower-body the pants pool,
 * dresses their own; dress is women-only (men falls back to women).
 */

export type Bucket = "shirt" | "pants" | "dress";
export type Gender = "women" | "men";

/** Standard try-on prompt: swap only the clothing, keep the model. */
export const TRYON_PROMPT = [
  "Put the clothing from the uploaded garment image",
  "onto this model. Keep everything exactly the same",
  "— same pose, same crop, same body angle, same",
  "skin color, same lighting, same background, same",
  "hands position. Do not show face. Do not change",
  "anything about the model. Only replace the clothing.",
].join(" ");

/**
 * Base prompt + an English description of THIS garment (free-text
 * description + the cut/rise fit phrase) so FashAI renders the actual
 * fit/vibe instead of a generic try-on. Falls back to the bare
 * TRYON_PROMPT when nothing extra is known.
 */
export function buildTryonPrompt(opts: {
  description?: string | null;
  cut?: string | null;
  rise?: string | null;
}): string {
  const fit = fitPhraseEn(opts.cut, opts.rise);
  const desc = (opts.description ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
  const bits = [fit, desc].filter(Boolean);
  if (bits.length === 0) return TRYON_PROMPT;
  return (
    `${TRYON_PROMPT} The garment is: ${bits.join(" — ")}. ` +
    "Match its exact fit, length, cut and drape on the model; do not " +
    "restyle or change its silhouette."
  );
}

export function bucketForCategory(category: string): Bucket | null {
  switch (category) {
    case "top":
    case "jacket":
    case "sweater":
      return "shirt";
    case "bottom":
    case "skirt":
      return "pants";
    case "dress":
      return "dress";
    default:
      return null;
  }
}

function modelPoolDir(bucket: Bucket, gender: Gender): string {
  const root = path.join(process.cwd(), "fashn-ai");
  const genderDir = gender === "men" && bucket !== "dress" ? "men" : "women";
  const folder =
    bucket === "shirt" ? "shirts" : bucket === "pants" ? "pants" : "dresses";
  return path.join(root, genderDir, folder, "modified-bg");
}

function listPool(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => !f.startsWith(".") && /\.(jpe?g|png|webp)$/i.test(f));
}

/**
 * Absolute path of a random model image for (bucket, gender). Falls
 * back to the women's pool when a men's pool is empty so menswear
 * doesn't hard-fail before men's source photos exist. Throws when no
 * pool image is available at all.
 */
export function pickRandomModel(bucket: Bucket, gender: Gender): string {
  const primary = modelPoolDir(bucket, gender);
  const primaryFiles = listPool(primary);
  if (primaryFiles.length > 0) {
    return path.join(
      primary,
      primaryFiles[Math.floor(Math.random() * primaryFiles.length)]
    );
  }
  if (gender === "men") {
    const fallback = modelPoolDir(bucket, "women");
    const fallbackFiles = listPool(fallback);
    if (fallbackFiles.length > 0) {
      console.warn(
        `[fashaiModelPool] men/${bucket}/modified-bg/ empty, using women's pool`
      );
      return path.join(
        fallback,
        fallbackFiles[Math.floor(Math.random() * fallbackFiles.length)]
      );
    }
  }
  throw new Error(
    `No model images in ${path.relative(process.cwd(), primary)}`
  );
}

export function fileToDataUri(filePath: string): string {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const mime =
    ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  const b64 = fs.readFileSync(filePath).toString("base64");
  return `data:${mime};base64,${b64}`;
}
