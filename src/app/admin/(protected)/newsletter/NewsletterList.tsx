"use client";

import { useState } from "react";

interface Subscriber {
  id: string;
  email: string;
  source: string;
  consent_at: string;
  created_at: string;
  confirmed_at: string | null;
  unsubscribed_at: string | null;
}

const SOURCE_LABEL: Record<string, string> = {
  home: "דף הבית",
  checkout: "קופה",
  unknown: "—",
};

type Status = "active" | "pending" | "unsubscribed";

function statusOf(s: Subscriber): Status {
  if (s.unsubscribed_at) return "unsubscribed";
  if (s.confirmed_at) return "active";
  return "pending";
}

// CSV export uses RFC 4180 quoting: wrap in quotes, double any internal
// quotes. Emails don't normally contain commas or quotes, but doing this
// correctly costs nothing and protects us from a future source label
// that does.
function toCsv(rows: Subscriber[]): string {
  const header = [
    "email",
    "source",
    "consent_at",
    "confirmed_at",
    "unsubscribed_at",
  ];
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = rows.map((r) =>
    [
      r.email,
      r.source,
      r.consent_at,
      r.confirmed_at ?? "",
      r.unsubscribed_at ?? "",
    ]
      .map(esc)
      .join(","),
  );
  return [header.join(","), ...lines].join("\n");
}

function downloadCsv(rows: Subscriber[], filenameSuffix: string) {
  const csv = toCsv(rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `newsletter-${filenameSuffix}-${new Date()
    .toISOString()
    .slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

type Filter = "active" | "pending" | "unsubscribed" | "all";

export default function NewsletterList({
  subscribers,
}: {
  subscribers: Subscriber[];
}) {
  // Default to "active" — these are the only people we may legally send
  // marketing to (double-opted-in AND not opted out). Pending hasn't
  // completed consent; unsubscribed has revoked it. Anyone exporting a
  // CSV to feed a send must start from this view by default so an
  // accidental "select all" can't include invalid consent states.
  const [filter, setFilter] = useState<Filter>("active");

  const filtered = subscribers.filter((s) => {
    const st = statusOf(s);
    if (filter === "all") return true;
    return st === filter;
  });

  if (subscribers.length === 0) {
    return (
      <p className="text-sm" style={{ color: "#6B6B6B" }}>
        אין עדיין נרשמים לרשימת התפוצה.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex gap-1 rounded-lg border p-1"
          style={{ borderColor: "#ECECEC" }}
        >
          {(
            [
              ["active", "פעילים"],
              ["pending", "ממתינים"],
              ["unsubscribed", "הוסרו"],
              ["all", "הכל"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className="px-3 py-1 text-xs font-semibold rounded-md transition-colors"
              style={{
                backgroundColor: filter === value ? "#000000" : "transparent",
                color: filter === value ? "#FFFFFF" : "#333333",
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => downloadCsv(filtered, filter)}
          disabled={filtered.length === 0}
          className="px-4 py-2 text-xs font-semibold rounded-lg border transition-colors hover:bg-[#000000] hover:text-white hover:border-[#000000] disabled:opacity-40 disabled:cursor-not-allowed"
          style={{ borderColor: "#ECECEC", cursor: "pointer" }}
        >
          ייצוא CSV ({filtered.length})
        </button>
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm" style={{ color: "#6B6B6B" }}>
          אין רשומות לתצוגה בסינון הנוכחי.
        </p>
      ) : (
        <div
          className="rounded-xl overflow-hidden border"
          style={{ borderColor: "#ECECEC" }}
        >
          <table className="w-full text-sm">
            <thead style={{ backgroundColor: "#FAFAFA" }}>
              <tr className="text-right">
                <th className="px-4 py-3 font-semibold">אימייל</th>
                <th className="px-4 py-3 font-semibold">מקור</th>
                <th className="px-4 py-3 font-semibold">סטטוס</th>
                <th className="px-4 py-3 font-semibold">תאריך הסכמה</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => {
                const st = statusOf(s);
                return (
                  <tr
                    key={s.id}
                    className="border-t"
                    style={{ borderColor: "#ECECEC" }}
                  >
                    <td className="px-4 py-3" dir="ltr">
                      {s.email}
                    </td>
                    <td className="px-4 py-3">
                      {SOURCE_LABEL[s.source] ?? s.source}
                    </td>
                    <td className="px-4 py-3">
                      {st === "active" && (
                        <span
                          className="inline-block px-2 py-0.5 rounded text-xs font-semibold"
                          style={{
                            backgroundColor: "#E8F5E9",
                            color: "#1B5E20",
                          }}
                        >
                          פעיל
                        </span>
                      )}
                      {st === "pending" && (
                        <span
                          className="inline-block px-2 py-0.5 rounded text-xs font-semibold"
                          style={{
                            backgroundColor: "#FFF3E0",
                            color: "#9C6200",
                          }}
                        >
                          ממתין
                        </span>
                      )}
                      {st === "unsubscribed" && (
                        <span
                          className="inline-block px-2 py-0.5 rounded text-xs font-semibold"
                          style={{
                            backgroundColor: "#FFEBEE",
                            color: "#B71C1C",
                          }}
                        >
                          הוסר
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3" style={{ color: "#6B6B6B" }}>
                      {new Date(s.consent_at).toLocaleString("he-IL")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
