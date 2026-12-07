import "server-only";
import { unstable_cache } from "next/cache";
import { supabase } from "./supabase";

export interface SiteSettings {
  hidden_categories: string[];
  hidden_subcategories: string[];
}

const EMPTY: SiteSettings = {
  hidden_categories: [],
  hidden_subcategories: [],
};

// Cache the read for 60s so every rendered page doesn't hit the DB. The admin
// update handler calls `revalidateTag("site-settings")` after a write, so
// admins see their change immediately; public visitors tolerate up to 60s of
// staleness.
async function fetchSiteSettings(): Promise<SiteSettings> {
  const { data, error } = await supabase
    .from("site_settings")
    .select("hidden_categories, hidden_subcategories")
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    console.error("[siteSettings] fetch failed:", error.message);
    return EMPTY;
  }
  return {
    hidden_categories: data?.hidden_categories ?? [],
    hidden_subcategories: data?.hidden_subcategories ?? [],
  };
}

export const getSiteSettings = unstable_cache(
  fetchSiteSettings,
  ["site-settings"],
  { revalidate: 60, tags: ["site-settings"] }
);

export const SITE_SETTINGS_CACHE_TAG = "site-settings";
