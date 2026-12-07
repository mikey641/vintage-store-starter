import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { formatPrice } from "@/lib/utils";
import type { InventoryBatch } from "@/lib/types";

async function getBatches(): Promise<InventoryBatch[]> {
  const { data } = await supabaseAdmin
    .from("inventory_batches")
    .select("*")
    .order("created_at", { ascending: false });
  return data ?? [];
}

const SOURCE_LABELS: Record<string, string> = {
  italy: "איטליה",
  thailand: "תאילנד",
  local: "מקומי",
};

export default async function AdminInventoryPage() {
  const batches = await getBatches();

  const totalPieces = batches.reduce((s, b) => s + (b.total_pieces ?? 0), 0);
  const totalCost = batches.reduce(
    (s, b) => s + (b.total_cost ?? 0) + (b.shipping_cost ?? 0) + (b.customs_cost ?? 0),
    0
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
          מלאי ({batches.length})
        </h1>
        <Link
          href="/admin/inventory/new"
          className="px-5 py-2.5 text-sm font-semibold rounded-lg"
          style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
        >
          + הוספת מלאי
        </Link>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <SummaryCard label="סה״כ משלוחים" value={batches.length.toString()} />
        <SummaryCard label="סה״כ פריטים" value={totalPieces.toString()} />
        <SummaryCard label="עלות כוללת" value={formatPrice(totalCost)} />
      </div>

      {batches.length === 0 ? (
        <div
          className="rounded-xl p-10 text-center text-sm"
          style={{ backgroundColor: "#FAFAFA", color: "#6B6B6B" }}
        >
          אין משלוחי מלאי עדיין. לחצו על &ldquo;+ הוספת מלאי&rdquo; כדי להוסיף ראשון.
        </div>
      ) : (
        <div className="rounded-xl overflow-hidden" style={{ backgroundColor: "#FAFAFA" }}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: "#ECECEC" }}>
                {["מקור", "ספק", "תאריך", "משקל", "פריטים", "עלות", "משלוח", "מכס", "סה״כ"].map((h) => (
                  <th key={h} className="text-right p-3 font-medium" style={{ color: "#6B6B6B" }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => {
                const total =
                  (b.total_cost ?? 0) + (b.shipping_cost ?? 0) + (b.customs_cost ?? 0);
                return (
                  <tr
                    key={b.id}
                    className="border-b last:border-0 hover:bg-[#F5F5F5]"
                    style={{ borderColor: "#ECECEC" }}
                  >
                    <td className="p-3 font-medium">{SOURCE_LABELS[b.source] ?? b.source}</td>
                    <td className="p-3">{b.supplier ?? "—"}</td>
                    <td className="p-3" dir="ltr">
                      {b.date_received ?? "—"}
                    </td>
                    <td className="p-3">{b.total_kg ? `${b.total_kg} ק״ג` : "—"}</td>
                    <td className="p-3">{b.total_pieces ?? "—"}</td>
                    <td className="p-3">{b.total_cost ? formatPrice(b.total_cost) : "—"}</td>
                    <td className="p-3">{b.shipping_cost ? formatPrice(b.shipping_cost) : "—"}</td>
                    <td className="p-3">{b.customs_cost ? formatPrice(b.customs_cost) : "—"}</td>
                    <td className="p-3 font-semibold">{formatPrice(total)}</td>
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

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl p-5" style={{ backgroundColor: "#FAFAFA" }}>
      <p className="text-xs mb-1" style={{ color: "#6B6B6B" }}>{label}</p>
      <p className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
        {value}
      </p>
    </div>
  );
}
