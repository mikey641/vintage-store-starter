"""
Python port of scripts/fix-hanger-images.ts (no Node on this machine).

Removes the hanger background, auto-tones (the raw shots are a bit
dark), composites the subject on the catalogue gray (#F8F8F8), uploads
to a fresh unique path (so a CDN/browser cache never serves a stale
image), and updates the product row.

Modes:
  python scripts/fix_hanger_images.py
      Process products still flagged bg_removed=false. Snapshots the
      pre-swap URLs into original_images (once, never overwritten),
      swaps images -> the new URLs, sets bg_removed=true.
  python scripts/fix_hanger_images.py --reprocess
      Re-run from the UNTOUCHED original_images (e.g. after changing
      the look). Regenerates every product that has an originals
      snapshot, swaps images -> fresh URLs, keeps original_images,
      leaves bg_removed=true.
  add --dry-run to either to process locally without upload/DB writes.

Reads NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from
.env.local (service-role key required for storage writes).
"""

import io
import os
import sys
import uuid
import pathlib

import requests
from PIL import Image
from rembg import remove

BG = (248, 248, 248)  # #F8F8F8 catalogue gray
BUCKET = "product-images"
DRY = "--dry-run" in sys.argv
REPROCESS = "--reprocess" in sys.argv

# Strong but NATURAL lift via a gamma curve (same factor on R/G/B, so
# no colour cast — unlike autocontrast). Gamma lifts shadows/mids a lot
# without clipping highlights or washing colours to grey, which plain
# linear brightness can't do on very dark denim. Higher = brighter.
GAMMA = 1.4
_GAMMA_LUT = [
    min(255, int((i / 255.0) ** (1.0 / GAMMA) * 255 + 0.5))
    for i in range(256)
] * 3  # x3: one identical ramp per RGB channel for Image.point()

ROOT = pathlib.Path(__file__).resolve().parent.parent
ENV = ROOT / ".env.local"


def load_env() -> dict:
    out = {}
    if ENV.exists():
        for line in ENV.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, _, v = line.partition("=")
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


env = load_env()
URL = env.get("NEXT_PUBLIC_SUPABASE_URL", "").rstrip("/")
KEY = env.get("SUPABASE_SERVICE_ROLE_KEY", "")
if not URL or not KEY:
    sys.exit("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in .env.local")

REST = f"{URL}/rest/v1"
STORAGE = f"{URL}/storage/v1"
PUBLIC = f"{STORAGE}/object/public/{BUCKET}"
H = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}


def enhance(img: Image.Image) -> Image.Image:
    return img.convert("RGB").point(_GAMMA_LUT)


def process(raw: bytes) -> bytes:
    """raw photo bytes -> auto-toned, bg-removed, #F8F8F8 JPEG bytes."""
    toned = enhance(Image.open(io.BytesIO(raw)))
    buf = io.BytesIO()
    toned.save(buf, format="PNG")
    cut = remove(buf.getvalue())  # u2net -> RGBA
    fg = Image.open(io.BytesIO(cut)).convert("RGBA")
    out = Image.new("RGB", fg.size, BG)
    out.paste(fg, (0, 0), fg)
    jpg = io.BytesIO()
    out.save(jpg, format="JPEG", quality=92)
    return jpg.getvalue()


def fresh_path(src_url: str) -> str:
    base = os.path.splitext(os.path.basename(src_url.split("?")[0]))[0]
    base = base.split("-bg-")[0]  # don't stack -bg- suffixes on reruns
    return f"{base}-bg-{uuid.uuid4().hex[:8]}.jpg"


def fetch_products() -> list:
    params = {
        "select": "id,images,original_images",
        "order": "created_at",
    }
    params["original_images"] = "not.is.null" if REPROCESS else "is.null"
    if not REPROCESS:
        params["bg_removed"] = "eq.false"
    r = requests.get(f"{REST}/products", headers=H, params=params, timeout=60)
    r.raise_for_status()
    return r.json()


def upload(path: str, jpeg: bytes) -> str:
    r = requests.post(
        f"{STORAGE}/object/{BUCKET}/{path}",
        headers={**H, "Content-Type": "image/jpeg", "x-upsert": "true"},
        data=jpeg,
        timeout=120,
    )
    r.raise_for_status()
    return f"{PUBLIC}/{path}"


def patch_product(pid: str, body: dict) -> None:
    r = requests.patch(
        f"{REST}/products",
        headers={**H, "Content-Type": "application/json", "Prefer": "return=minimal"},
        params={"id": f"eq.{pid}"},
        json=body,
        timeout=60,
    )
    r.raise_for_status()


def main() -> None:
    products = fetch_products()
    mode = "reprocess from originals" if REPROCESS else "first pass"
    print(f"{len(products)} product(s) — {mode}"
          f"{' (dry run)' if DRY else ''}\n")
    ok = failed = 0

    for p in products:
        pid = p["id"]
        # Reprocess works from the untouched raw snapshot; first pass
        # works from the current (still-raw) images.
        src = (p.get("original_images") if REPROCESS else p.get("images")) or []
        new_urls = []
        had_failure = False

        for u in src:
            fn = os.path.basename(u.split("?")[0])
            # The FashAI model photo (ai-*) is NOT a hanger flat-lay —
            # keep it in place untouched; only bg-remove the flat-lays.
            if fn.startswith("ai-"):
                new_urls.append(u)
                continue
            print(f"  {pid[:8]} {fn} ... ", end="", flush=True)
            try:
                raw = requests.get(u, timeout=120)
                raw.raise_for_status()
                jpg = process(raw.content)
                if DRY:
                    new_urls.append(u)
                else:
                    new_urls.append(upload(fresh_path(u), jpg))
                print("done" + (" (dry)" if DRY else ""))
                ok += 1
            except Exception as e:  # noqa: BLE001
                print(f"FAILED: {e}")
                failed += 1
                had_failure = True
                new_urls.append(u)  # keep slot/order on failure

        if DRY:
            continue

        body = {"images": new_urls}
        if not REPROCESS:
            if not p.get("original_images"):
                body["original_images"] = p.get("images") or []
            if not had_failure:
                body["bg_removed"] = True
        try:
            patch_product(pid, body)
            print(f"  -> DB updated {pid[:8]}"
                  f"{' (still flagged — had a failure)' if had_failure and not REPROCESS else ''}")
        except Exception as e:  # noqa: BLE001
            print(f"  -> DB update FAILED {pid[:8]}: {e}")

    print(f"\nDone. ok={ok} failed={failed}")


if __name__ == "__main__":
    main()
