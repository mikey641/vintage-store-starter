import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import {
  CATEGORIES,
  SUBCATEGORIES,
  type GenderKey,
} from "@/lib/utils";
import { SITE_SETTINGS_CACHE_TAG } from "@/lib/siteSettings";

// Whitelist of category / subcategory slugs that admins are allowed to hide.
// Prevents a malformed PATCH from dropping arbitrary strings into the DB.
const VALID_CATEGORIES: Set<string> = new Set(CATEGORIES.map((c) => c.value));
const VALID_SUBCATEGORIES = new Set<string>();
for (const g of ["women", "men"] as const satisfies readonly GenderKey[]) {
  for (const subs of Object.values(SUBCATEGORIES[g])) {
    for (const sub of subs) VALID_SUBCATEGORIES.add(sub.value);
  }
}

// Pickup address fields stored on site_settings.id=1. Kept as flat
// text columns rather than JSONB so a future settings page can edit
// them with a plain `<input>` per field.
const PICKUP_FIELDS = [
  "pickup_name",
  "pickup_phone",
  "pickup_email",
  "pickup_city",
  "pickup_street",
  "pickup_number",
  "pickup_apartment",
  "pickup_floor",
  "pickup_zip",
  "pickup_notes",
] as const;
type PickupField = (typeof PICKUP_FIELDS)[number];

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const { data, error } = await supabaseAdmin
    .from("site_settings")
    .select(
      `hidden_categories, hidden_subcategories, updated_at, ${PICKUP_FIELDS.join(", ")}`
    )
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const row = (data ?? {}) as Record<string, unknown>;
  const pickup: Record<string, string> = {};
  for (const f of PICKUP_FIELDS) {
    pickup[f] = typeof row[f] === "string" ? (row[f] as string) : "";
  }
  return NextResponse.json({
    hidden_categories: (row.hidden_categories as string[] | undefined) ?? [],
    hidden_subcategories:
      (row.hidden_subcategories as string[] | undefined) ?? [],
    updated_at: row.updated_at ?? null,
    ...pickup,
  });
}

export async function PATCH(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const raw = body as Record<string, unknown>;
  const hiddenCats = Array.isArray(raw.hidden_categories)
    ? Array.from(new Set(raw.hidden_categories.filter((v): v is string => typeof v === "string")))
    : [];
  const hiddenSubs = Array.isArray(raw.hidden_subcategories)
    ? Array.from(new Set(raw.hidden_subcategories.filter((v): v is string => typeof v === "string")))
    : [];

  const badCat = hiddenCats.find((c) => !VALID_CATEGORIES.has(c));
  if (badCat) {
    return NextResponse.json(
      { error: `Unknown category: ${badCat}` },
      { status: 400 }
    );
  }
  const badSub = hiddenSubs.find((s) => !VALID_SUBCATEGORIES.has(s));
  if (badSub) {
    return NextResponse.json(
      { error: `Unknown subcategory: ${badSub}` },
      { status: 400 }
    );
  }

  // Pickup fields are simple strings. Trim and only persist the keys
  // the admin actually sent, so a partial PATCH from one section
  // doesn't clobber another section's data.
  const pickupPatch: Partial<Record<PickupField, string | null>> = {};
  for (const f of PICKUP_FIELDS) {
    const v = raw[f];
    if (typeof v === "string") {
      const trimmed = v.trim();
      pickupPatch[f] = trimmed === "" ? null : trimmed;
    }
  }

  const hasCategoryUpdates =
    Array.isArray(raw.hidden_categories) ||
    Array.isArray(raw.hidden_subcategories);
  const upsertPayload: Record<string, unknown> = { id: 1 };
  if (hasCategoryUpdates) {
    upsertPayload.hidden_categories = hiddenCats;
    upsertPayload.hidden_subcategories = hiddenSubs;
  }
  Object.assign(upsertPayload, pickupPatch);

  const { error } = await supabaseAdmin
    .from("site_settings")
    .upsert(upsertPayload, { onConflict: "id" });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  // Invalidate the cached read so visitors see the change within the next render.
  // Next 16 requires a cache-life profile; "max" opts into stale-while-revalidate.
  revalidateTag(SITE_SETTINGS_CACHE_TAG, "max");
  return NextResponse.json({ ok: true });
}
