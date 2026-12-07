// Applies AI background removal to hanger/flat-lay product images stored in
// Supabase (any image whose storage path does NOT start with "ai-").
// Composites the result onto a solid #F8F8F8 background, then upserts the
// result back as the same -fixed.jpg path so no DB changes are needed.
//
// Run with:
//   npx tsx scripts/fix-hanger-images.ts
//
// Add --dry-run to preview without uploading.

import * as fs from "node:fs";
import * as path from "node:path";
import sharp from "sharp";
import { removeBackground } from "@imgly/background-removal-node";
import { createClient } from "@supabase/supabase-js";

// ── config ───────────────────────────────────────────────────────────────────

const BG = { r: 248, g: 248, b: 248 }; // #F8F8F8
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
const BASE_URL = `${envVars["NEXT_PUBLIC_SUPABASE_URL"]}/storage/v1/object/public/${BUCKET}`;

// ── helpers ──────────────────────────────────────────────────────────────────

function storagePathFromUrl(url: string): string {
  const marker = `/object/public/${BUCKET}/`;
  return url.slice(url.indexOf(marker) + marker.length);
}

function stripSuffixes(filename: string): string {
  // Strip any combination of -wb, -fixed, and -bg suffixes (with optional extension)
  return filename.replace(/((-wb)|(-fixed)|(-bg))+(\.[^.]+)?$/, "");
}

async function fetchBuffer(url: string): Promise<Buffer | null> {
  const res = await fetch(url);
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

async function removeBg(inputBuf: Buffer): Promise<Buffer> {
  // Write to a temp file so @imgly can read it as a URL
  const tmp = path.join(
    require("os").tmpdir(),
    `hanger-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`
  );
  fs.writeFileSync(tmp, inputBuf);
  try {
    const blob = await removeBackground(`file://${tmp}`, {
      output: { format: "image/png", quality: 1 },
    });
    return Buffer.from(await blob.arrayBuffer());
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

async function compositeOnBg(pngBuf: Buffer): Promise<Buffer> {
  const { width, height } = await sharp(pngBuf).metadata();
  return sharp({
    create: {
      width: width!,
      height: height!,
      channels: 3,
      background: BG,
    },
  })
    .composite([{ input: pngBuf, blend: "over" }])
    .jpeg({ quality: 92 })
    .toBuffer();
}

// ── main ─────────────────────────────────────────────────────────────────────

async function main() {
  // Only items still flagged bg_removed=false (the batch importer posts
  // live with the raw hanger photo + this flag). We clear the flag per
  // product once its photos are swapped, so the script is incremental
  // and safe to re-run — already-done items are skipped by this filter.
  const { data: products, error } = await supabase
    .from("products")
    .select("id, images")
    .eq("bg_removed", false)
    .not("images", "is", null);

  if (error) { console.error(error.message); process.exit(1); }

  let ok = 0, skipped = 0, failed = 0;
  const failedProducts = new Set<string>();
  const updatedUrls: { productId: string; oldUrl: string; newUrl: string }[] = [];

  for (const product of products ?? []) {
    const images: string[] = product.images ?? [];

    // Two product shapes live in this table:
    //  • AI try-on flow: images[0] is an "ai-" model photo (DON'T touch),
    //    images[1] is the hanger/flat-lay — the only one to fix.
    //  • Batch importer: images = [front, back], BOTH are raw garment
    //    photos with the hanger background and BOTH need fixing
    //    (there is no ai- model photo).
    // Single-image, non-ai-: that one image is the hanger.
    const img0IsAi =
      images[0] &&
      path.basename(storagePathFromUrl(images[0])).startsWith("ai-");
    const toProcess: string[] = [];
    if (images.length === 1 && !img0IsAi) {
      toProcess.push(images[0]);
    } else if (images.length >= 2 && img0IsAi) {
      toProcess.push(images[1]); // try-on flow — flat-lay only
    } else if (images.length >= 2) {
      toProcess.push(images[0], images[1]); // batch importer — front + back
    }

    for (const url of toProcess) {
      const currentPath = storagePathFromUrl(url);
      const filename = path.basename(currentPath);

      if (filename.startsWith("ai-")) {
        console.log(`  — skip (AI) ${filename}`);
        skipped++;
        continue;
      }

      // Resolve to the original (pre-fixed) path
      const baseName = stripSuffixes(currentPath.replace(/\.[^.]+$/, ""));

      // Try to find the original file in storage
      let originalBuf: Buffer | null = null;
      let originalUrl = "";
      for (const ext of [".jpg", ".jpeg", ".png", ".webp"]) {
        const candidate = `${BASE_URL}/${baseName}${ext}`;
        const buf = await fetchBuffer(candidate);
        if (buf) { originalBuf = buf; originalUrl = candidate; break; }
      }
      if (!originalBuf) {
        console.log(`  ✗ no original found for ${baseName}, skipping`);
        skipped++;
        continue;
      }

      // Use a distinct suffix so the new URL bypasses CDN cache for the old -fixed.jpg
      const bgPath = `${baseName}-bg.jpg`;
      const bgUrl = `${BASE_URL}/${bgPath}`;
      process.stdout.write(`  ⟳ ${baseName} … `);

      try {
        const noBgPng = await removeBg(originalBuf);
        const result = await compositeOnBg(noBgPng);

        if (!DRY) {
          const { error: upErr } = await supabase.storage
            .from(BUCKET)
            .upload(bgPath, result, { contentType: "image/jpeg", upsert: true });
          if (upErr) throw new Error(upErr.message);
        }
        console.log(`done${DRY ? " (dry)" : ""}`);
        ok++;
        // Track which product images need their DB URL updated
        updatedUrls.push({ productId: product.id, oldUrl: url, newUrl: bgUrl });
      } catch (err) {
        console.log(`FAILED: ${err instanceof Error ? err.message : err}`);
        failed++;
        failedProducts.add(product.id); // don't clear the flag for this one
      }
    }
  }

  // Update DB: swap old URL → new URL in each product's images array
  if (!DRY && updatedUrls.length > 0) {
    // Group by product
    const byProduct = new Map<string, { oldUrl: string; newUrl: string }[]>();
    for (const u of updatedUrls) {
      if (!byProduct.has(u.productId)) byProduct.set(u.productId, []);
      byProduct.get(u.productId)!.push(u);
    }
    for (const [productId, swaps] of byProduct) {
      const { data: row } = await supabase
        .from("products")
        .select("images, original_images")
        .eq("id", productId)
        .single();
      if (!row) continue;
      const currentImages = row.images as string[];
      const newImages = currentImages.map((img: string) => {
        const swap = swaps.find((s) => s.oldUrl === img);
        return swap ? swap.newUrl : img;
      });
      // Clear the flag only when every image for this product was
      // processed without a failure — a partially-failed product stays
      // flagged so a re-run picks it up again.
      const clearFlag = !failedProducts.has(productId);
      // Snapshot the pre-swap URLs ONCE so a bad cut-out can be
      // reverted. Never overwrite — on a re-run original_images
      // already holds the true raw URLs (current images are -bg).
      const existingOriginals = row.original_images as string[] | null;
      const haveOriginals =
        Array.isArray(existingOriginals) && existingOriginals.length > 0;
      const update: Record<string, unknown> = { images: newImages };
      if (clearFlag) update.bg_removed = true;
      if (!haveOriginals) update.original_images = currentImages;
      const { error: updErr } = await supabase
        .from("products")
        .update(update)
        .eq("id", productId);
      if (updErr) console.error(`  DB update failed for ${productId}: ${updErr.message}`);
      else
        console.log(
          `  ✓ DB updated for ${productId}${clearFlag ? " (bg_removed=true)" : " (still flagged — had a failure)"}`
        );
    }
  }

  console.log(`\nDone. ok=${ok} skipped=${skipped} failed=${failed}`);
}

main();
