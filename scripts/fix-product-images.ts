// Downloads the original Supabase product images (stripping -wb suffixes),
// applies a per-image white-balance shift via sharp recomb to target #F8F8F8,
// uploads as a clean -fixed.jpg, and updates the DB.
//
// Run with:
//   npx tsx scripts/fix-product-images.ts
//
// Add --dry-run to preview without uploading or touching the DB.

import * as fs from "node:fs";
import * as path from "node:path";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";

// ── config ───────────────────────────────────────────────────────────────────

const TARGET = { r: 248, g: 248, b: 248 };
const DRY = process.argv.includes("--dry-run");

const envPath = path.resolve(__dirname, "../.env.local");
const envVars: Record<string, string> = {};
for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
  const [k, ...rest] = line.split("=");
  if (k && rest.length) envVars[k.trim()] = rest.join("=").trim();
}

const supabase = createClient(
  envVars["NEXT_PUBLIC_SUPABASE_URL"],
  envVars["SUPABASE_SERVICE_ROLE_KEY"]
);
const BUCKET = "product-images";

// ── helpers ──────────────────────────────────────────────────────────────────

function stripSuffixes(filename: string): string {
  // Strip any combination of -wb, -fixed, and -bg suffixes (with optional extension)
  // e.g. "foo-wb-wb-fixed-bg.jpg" → "foo"
  return filename.replace(/((-wb)|(-fixed)|(-bg))+(\.[^.]+)?$/, "");
}

async function findOriginal(baseName: string): Promise<{ path: string; buffer: Buffer } | null> {
  for (const ext of [".png", ".jpg", ".jpeg", ".webp"]) {
    const p = baseName + ext;
    const res = await fetch(
      `${envVars["NEXT_PUBLIC_SUPABASE_URL"]}/storage/v1/object/public/${BUCKET}/${p}`
    );
    if (res.ok) return { path: p, buffer: Buffer.from(await res.arrayBuffer()) };
  }
  return null;
}

async function sampleBackground(buf: Buffer) {
  const { data, info } = await sharp(buf)
    .resize(200, 200, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const px = (x: number, y: number) => {
    const i = (y * width + x) * channels;
    return { r: data[i], g: data[i + 1], b: data[i + 2] };
  };
  const m = 8;
  const samples = [
    px(m, m), px(m + 5, m), px(m, m + 5),
    px(width - m, m), px(width - m - 5, m), px(width - m, m + 5),
    px(m, height - m), px(m + 5, height - m), px(m, height - m - 5),
    px(width - m, height - m), px(width - m - 5, height - m), px(width - m, height - m - 5),
  ];
  const avg = samples.reduce((a, p) => ({ r: a.r + p.r, g: a.g + p.g, b: a.b + p.b }), { r: 0, g: 0, b: 0 });
  return { r: Math.round(avg.r / 12), g: Math.round(avg.g / 12), b: Math.round(avg.b / 12) };
}

async function processBuffer(buf: Buffer): Promise<Buffer> {
  const bg = await sampleBackground(buf);
  const rM = Math.min(1.6, Math.max(0.8, TARGET.r / Math.max(bg.r, 1)));
  const gM = Math.min(1.6, Math.max(0.8, TARGET.g / Math.max(bg.g, 1)));
  const bM = Math.min(1.6, Math.max(0.8, TARGET.b / Math.max(bg.b, 1)));
  return sharp(buf)
    .recomb([[rM, 0, 0], [0, gM, 0], [0, 0, bM]])
    .jpeg({ quality: 92 })
    .toBuffer();
}

function storagePathFromUrl(url: string): string {
  const marker = `/object/public/${BUCKET}/`;
  return url.slice(url.indexOf(marker) + marker.length);
}

// ── main ─────────────────────────────────────────────────────────────────────

async function main() {
  const { data: products, error } = await supabase
    .from("products")
    .select("id, images")
    .not("images", "is", null);

  if (error) { console.error(error.message); process.exit(1); }

  let ok = 0, skipped = 0, failed = 0;

  for (const product of products ?? []) {
    const newImages: string[] = [];
    let changed = false;

    for (const url of product.images ?? []) {
      const currentPath = storagePathFromUrl(url);
      const baseName = stripSuffixes(currentPath.replace(/\.[^.]+$/, ""));
      const fixedPath = baseName + "-fixed.jpg";
      const fixedUrl = `${envVars["NEXT_PUBLIC_SUPABASE_URL"]}/storage/v1/object/public/${BUCKET}/${fixedPath}`;

      process.stdout.write(`  ⟳ ${baseName} … `);

      const original = await findOriginal(baseName);
      if (!original) {
        console.log(`no original found, keeping current`);
        newImages.push(url);
        skipped++;
        continue;
      }

      try {
        const processed = await processBuffer(original.buffer);
        if (!DRY) {
          const { error: upErr } = await supabase.storage
            .from(BUCKET)
            .upload(fixedPath, processed, { contentType: "image/jpeg", upsert: true });
          if (upErr) throw new Error(upErr.message);
        }
        console.log(`done${DRY ? " (dry)" : ""}`);
        newImages.push(fixedUrl);
        changed = true;
        ok++;
      } catch (err) {
        console.log(`FAILED: ${err instanceof Error ? err.message : err}`);
        newImages.push(url);
        failed++;
      }
    }

    if (changed && !DRY) {
      const { error: updErr } = await supabase
        .from("products")
        .update({ images: newImages })
        .eq("id", product.id);
      if (updErr) console.error(`  DB update failed: ${updErr.message}`);
    }
  }

  console.log(`\nDone. fixed=${ok} skipped=${skipped} failed=${failed}`);
}

main();
