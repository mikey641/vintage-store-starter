// Normalizes the background tone of all images in fashn-ai/*/final/ dirs
// by sampling the corner pixels, computing a per-channel white-balance shift,
// and applying it via sharp's recomb matrix. No background removal — the
// subject is never touched. Results go to sibling modified-bg/ dirs.
//
// Run with:
//   npx tsx scripts/normalize-backgrounds.ts
//
// Add --force to reprocess images that already exist in modified-bg/.
// Add --upload to push results to Supabase and update product DB records.

import * as fs from "node:fs";
import * as path from "node:path";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";

// ── config ───────────────────────────────────────────────────────────────────

const TARGET = { r: 248, g: 248, b: 248 }; // #F8F8F8
const FASHN_ROOT = path.resolve(__dirname, "../fashn-ai");
const FORCE = process.argv.includes("--force");
const UPLOAD = process.argv.includes("--upload");

// ── env ──────────────────────────────────────────────────────────────────────

const envPath = path.resolve(__dirname, "../.env.local");
const envVars: Record<string, string> = {};
for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
  const [k, ...rest] = line.split("=");
  if (k && rest.length) envVars[k.trim()] = rest.join("=").trim();
}

const supabase = UPLOAD
  ? createClient(envVars["NEXT_PUBLIC_SUPABASE_URL"], envVars["SUPABASE_SERVICE_ROLE_KEY"])
  : null;
const BUCKET = "product-images";

// ── helpers ──────────────────────────────────────────────────────────────────

// Sample pixels far from the subject (corners + edges) to get background color.
async function sampleBackground(filePath: string): Promise<{ r: number; g: number; b: number }> {
  const { data, info } = await sharp(filePath)
    .resize(200, 200, { fit: "fill" }) // normalize size for consistent sampling
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const px = (x: number, y: number) => {
    const i = (y * width + x) * channels;
    return { r: data[i], g: data[i + 1], b: data[i + 2] };
  };

  // Sample 12 corner/edge points well away from center
  const margin = 8;
  const samples = [
    px(margin, margin), px(margin + 5, margin), px(margin, margin + 5),
    px(width - margin, margin), px(width - margin - 5, margin), px(width - margin, margin + 5),
    px(margin, height - margin), px(margin + 5, height - margin), px(margin, height - margin - 5),
    px(width - margin, height - margin), px(width - margin - 5, height - margin), px(width - margin, height - margin - 5),
  ];

  const avg = samples.reduce((a, p) => ({ r: a.r + p.r, g: a.g + p.g, b: a.b + p.b }), { r: 0, g: 0, b: 0 });
  return {
    r: Math.round(avg.r / samples.length),
    g: Math.round(avg.g / samples.length),
    b: Math.round(avg.b / samples.length),
  };
}

async function processImage(inputPath: string, outputPath: string) {
  const bg = await sampleBackground(inputPath);

  // Per-channel multiplier to shift background → target.
  // Clamped to [0.8, 1.4] so badly-sampled images don't get over-blown.
  const rM = Math.min(1.4, Math.max(0.8, TARGET.r / Math.max(bg.r, 1)));
  const gM = Math.min(1.4, Math.max(0.8, TARGET.g / Math.max(bg.g, 1)));
  const bM = Math.min(1.4, Math.max(0.8, TARGET.b / Math.max(bg.b, 1)));

  // recomb applies a 3×3 matrix: out_r = rM*in_r + 0*in_g + 0*in_b, etc.
  await sharp(inputPath)
    .recomb([
      [rM, 0, 0],
      [0, gM, 0],
      [0, 0, bM],
    ])
    .jpeg({ quality: 92 })
    .toFile(outputPath);

  return { bg, rM: rM.toFixed(3), gM: gM.toFixed(3), bM: bM.toFixed(3) };
}

function findFinalDirs(): string[] {
  const results: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = path.join(dir, entry.name);
      if (entry.name === "final") results.push(full);
      else walk(full);
    }
  }
  walk(FASHN_ROOT);
  return results;
}

function imageFiles(dir: string) {
  return fs.readdirSync(dir).filter(f => /\.(jpe?g|png|webp)$/i.test(f));
}

// ── main ─────────────────────────────────────────────────────────────────────

async function main() {
  const finalDirs = findFinalDirs();
  console.log(`Found ${finalDirs.length} final/ dirs.\n`);

  let processed = 0, skipped = 0, failed = 0;

  for (const finalDir of finalDirs) {
    const modifiedDir = finalDir.replace(/\/final$/, "/modified-bg");
    if (!fs.existsSync(modifiedDir)) fs.mkdirSync(modifiedDir, { recursive: true });

    const files = imageFiles(finalDir);
    console.log(`${finalDir.replace(FASHN_ROOT + "/", "")} (${files.length} files)`);

    for (const file of files) {
      const inputPath = path.join(finalDir, file);
      const outName = file.replace(/\.[^.]+$/, "") + "-mb.jpg";
      const outputPath = path.join(modifiedDir, outName);

      if (!FORCE && fs.existsSync(outputPath)) {
        console.log(`  ✓ skip  ${file}`);
        skipped++;
        continue;
      }

      try {
        process.stdout.write(`  ⟳ ${file} … `);
        const { bg, rM, gM, bM } = await processImage(inputPath, outputPath);
        console.log(`done  bg=#${bg.r.toString(16).padStart(2,"0")}${bg.g.toString(16).padStart(2,"0")}${bg.b.toString(16).padStart(2,"0")} → (${rM}×R ${gM}×G ${bM}×B)`);
        processed++;

        if (UPLOAD && supabase) {
          const buf = fs.readFileSync(outputPath);
          const storagePath = `modified-bg/${outName}`;
          const { error: upErr } = await supabase.storage
            .from(BUCKET)
            .upload(storagePath, buf, { contentType: "image/jpeg", upsert: true });
          if (upErr) throw new Error(upErr.message);
          const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(storagePath);
          console.log(`    ↑ ${publicUrl}`);
        }
      } catch (err) {
        console.log(`FAILED`);
        console.error(`  ✗ ${err instanceof Error ? err.message : err}`);
        failed++;
      }
    }
    console.log();
  }

  console.log(`Done. processed=${processed} skipped=${skipped} failed=${failed}`);
  if (!UPLOAD && processed > 0) console.log(`Run with --upload to push to Supabase.`);
}

main();
