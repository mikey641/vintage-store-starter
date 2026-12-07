"use client";

import { useEffect, useState } from "react";
import {
  CATEGORIES,
  SUBCATEGORIES,
  subcategoriesFor,
  type GenderKey,
} from "@/lib/utils";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";

// Union of subcategories across genders, deduped by value. Used to render a
// single section that covers every subcategory slug the system knows about.
function allSubcategoriesByCategory(): Record<string, { value: string; label: string }[]> {
  const out: Record<string, { value: string; label: string }[]> = {};
  for (const cat of CATEGORIES) {
    out[cat.value] = subcategoriesFor("", cat.value);
    void SUBCATEGORIES; // avoid unused-import
  }
  return out;
}
const SUBS_BY_CATEGORY = allSubcategoriesByCategory();

// Pickup-address fields used by the LionWheel shipping integration.
// Stored on site_settings; the order PATCH route reads them when
// creating a shipping task so admin can edit without touching env vars.
const PICKUP_FIELDS: { key: PickupKey; label: string; placeholder?: string }[] = [
  { key: "pickup_name", label: "שם", placeholder: "Vintage Store" },
  { key: "pickup_phone", label: "טלפון", placeholder: "0501234567" },
  { key: "pickup_email", label: "אימייל" },
  { key: "pickup_city", label: "עיר" },
  { key: "pickup_street", label: "רחוב" },
  { key: "pickup_number", label: "מספר" },
  { key: "pickup_apartment", label: "דירה" },
  { key: "pickup_floor", label: "קומה" },
  { key: "pickup_zip", label: "מיקוד" },
  { key: "pickup_notes", label: "הערות לנהג" },
];

type PickupKey =
  | "pickup_name"
  | "pickup_phone"
  | "pickup_email"
  | "pickup_city"
  | "pickup_street"
  | "pickup_number"
  | "pickup_apartment"
  | "pickup_floor"
  | "pickup_zip"
  | "pickup_notes";

const EMPTY_PICKUP: Record<PickupKey, string> = {
  pickup_name: "",
  pickup_phone: "",
  pickup_email: "",
  pickup_city: "",
  pickup_street: "",
  pickup_number: "",
  pickup_apartment: "",
  pickup_floor: "",
  pickup_zip: "",
  pickup_notes: "",
};

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hiddenCats, setHiddenCats] = useState<Set<string>>(new Set());
  const [hiddenSubs, setHiddenSubs] = useState<Set<string>>(new Set());
  const [pickup, setPickup] = useState<Record<PickupKey, string>>(EMPTY_PICKUP);
  const [savingPickup, setSavingPickup] = useState(false);
  const [pickupSaved, setPickupSaved] = useState("");
  const [pickupError, setPickupError] = useState("");
  const [error, setError] = useState<string>("");
  const [saved, setSaved] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/settings", {
          headers: { ...ADMIN_CSRF_FETCH_HEADERS },
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        setHiddenCats(new Set(data.hidden_categories ?? []));
        setHiddenSubs(new Set(data.hidden_subcategories ?? []));
        const nextPickup: Record<PickupKey, string> = { ...EMPTY_PICKUP };
        for (const { key } of PICKUP_FIELDS) {
          nextPickup[key] = typeof data[key] === "string" ? data[key] : "";
        }
        setPickup(nextPickup);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "שגיאה בטעינה");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function savePickup() {
    setSavingPickup(true);
    setPickupError("");
    setPickupSaved("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...ADMIN_CSRF_FETCH_HEADERS,
        },
        body: JSON.stringify(pickup),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setPickupSaved("כתובת האיסוף נשמרה");
    } catch (err) {
      setPickupError(err instanceof Error ? err.message : "שגיאה בשמירה");
    } finally {
      setSavingPickup(false);
    }
  }

  function toggle(setter: (s: Set<string>) => void, current: Set<string>, value: string) {
    const next = new Set(current);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    setter(next);
  }

  async function save() {
    setSaving(true);
    setError("");
    setSaved("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...ADMIN_CSRF_FETCH_HEADERS,
        },
        body: JSON.stringify({
          hidden_categories: [...hiddenCats],
          hidden_subcategories: [...hiddenSubs],
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setSaved("נשמר בהצלחה");
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה בשמירה");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-3xl">
        <h1 className="text-2xl font-bold mb-6" style={{ fontFamily: "var(--font-syne)" }}>
          הגדרות אתר
        </h1>
        <p style={{ color: "#6B6B6B" }}>טוען...</p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
          הגדרות אתר
        </h1>
        <p className="text-sm mt-1" style={{ color: "#6B6B6B" }}>
          סמנו קטגוריות או תת-קטגוריות כדי להסתיר אותן מהאתר. מוצרים שמשויכים אליהן לא יוצגו ללקוחות.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">הסתרת קטגוריות</h2>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => {
            const hidden = hiddenCats.has(cat.value);
            return (
              <button
                key={cat.value}
                type="button"
                onClick={() => toggle(setHiddenCats, hiddenCats, cat.value)}
                className="px-3 py-1.5 text-sm border transition-colors"
                style={{
                  borderColor: "#000000",
                  backgroundColor: hidden ? "#000000" : "#FFFFFF",
                  color: hidden ? "#FFFFFF" : "#000000",
                  cursor: "pointer",
                }}
              >
                {hidden ? "🚫 " : ""}{cat.label}
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-5">
        <h2 className="text-lg font-semibold">הסתרת תת-קטגוריות</h2>
        {CATEGORIES.map((cat) => {
          const subs = SUBS_BY_CATEGORY[cat.value] ?? [];
          if (subs.length === 0) return null;
          const catHidden = hiddenCats.has(cat.value);
          return (
            <div key={cat.value} className="space-y-2">
              <h3 className="text-sm font-medium" style={{ color: catHidden ? "#9CA3AF" : "#000000" }}>
                {cat.label}
                {catHidden && (
                  <span className="ms-2 text-xs" style={{ color: "#9CA3AF" }}>
                    (קטגוריית-אב מוסתרת — תת-קטגוריות לא יוצגו בכל מקרה)
                  </span>
                )}
              </h3>
              <div className="flex flex-wrap gap-2">
                {subs.map((sub) => {
                  const hidden = hiddenSubs.has(sub.value);
                  return (
                    <button
                      key={sub.value}
                      type="button"
                      onClick={() => toggle(setHiddenSubs, hiddenSubs, sub.value)}
                      disabled={catHidden}
                      className="px-3 py-1.5 text-xs border transition-colors"
                      style={{
                        borderColor: catHidden ? "#ECECEC" : "#000000",
                        backgroundColor: hidden ? "#000000" : "#FFFFFF",
                        color: hidden ? "#FFFFFF" : catHidden ? "#9CA3AF" : "#000000",
                        cursor: catHidden ? "not-allowed" : "pointer",
                        opacity: catHidden ? 0.5 : 1,
                      }}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </section>

      {error && (
        <p className="text-sm" style={{ color: "#B91C1C" }}>
          {error}
        </p>
      )}
      {saved && !error && (
        <p className="text-sm" style={{ color: "#047857" }}>
          {saved}
        </p>
      )}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="px-6 py-3 text-sm font-semibold rounded-lg transition-opacity hover:opacity-90 disabled:opacity-60"
          style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
        >
          {saving ? "שומר..." : "שמירה"}
        </button>
      </div>

      {/* Pickup (source) address — used by the LionWheel shipping
         integration. Independent save button so editing it doesn't
         touch the hidden-categories save and vice versa. */}
      <section
        className="space-y-4 pt-8 mt-4 border-t"
        style={{ borderColor: "#ECECEC" }}
      >
        <div>
          <h2 className="text-lg font-semibold">כתובת איסוף למשלוחים</h2>
          <p className="text-xs mt-1" style={{ color: "#6B6B6B" }}>
            פרטי המוצא שיופיעו בכל משלוח LionWheel. השדות יישלחו אוטומטית כשמסמנים הזמנה כ״נשלחה״.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {PICKUP_FIELDS.map((f) => {
            const isWide = f.key === "pickup_notes";
            return (
              <label
                key={f.key}
                className={`flex flex-col gap-1 text-sm ${isWide ? "sm:col-span-2" : ""}`}
              >
                <span style={{ color: "#6B6B6B" }}>{f.label}</span>
                {isWide ? (
                  <textarea
                    value={pickup[f.key]}
                    onChange={(e) =>
                      setPickup((p) => ({ ...p, [f.key]: e.target.value }))
                    }
                    placeholder={f.placeholder}
                    rows={2}
                    className="w-full px-3 py-2 rounded-lg border text-sm"
                    style={{ borderColor: "#DDDDDD" }}
                  />
                ) : (
                  <input
                    type="text"
                    value={pickup[f.key]}
                    onChange={(e) =>
                      setPickup((p) => ({ ...p, [f.key]: e.target.value }))
                    }
                    placeholder={f.placeholder}
                    className="w-full px-3 py-2 rounded-lg border text-sm"
                    style={{ borderColor: "#DDDDDD" }}
                  />
                )}
              </label>
            );
          })}
        </div>

        {pickupError && (
          <p className="text-sm" style={{ color: "#B91C1C" }}>
            {pickupError}
          </p>
        )}
        {pickupSaved && !pickupError && (
          <p className="text-sm" style={{ color: "#047857" }}>
            {pickupSaved}
          </p>
        )}

        <div>
          <button
            type="button"
            onClick={savePickup}
            disabled={savingPickup}
            className="px-6 py-3 text-sm font-semibold rounded-lg transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
          >
            {savingPickup ? "שומר..." : "שמירת כתובת איסוף"}
          </button>
        </div>
      </section>
    </div>
  );
}
