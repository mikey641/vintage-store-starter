import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { formatPrice } from "@/lib/utils";
import type { Order } from "@/lib/types";
import AdminGaPanel from "./AdminGaPanel";

async function getDashboardData() {
  const today = new Date().toISOString().split("T")[0];

  const [todayOrders, weekOrders, recentOrders, productCount] = await Promise.all([
    supabaseAdmin
      .from("orders")
      .select("total", { count: "exact" })
      .gte("created_at", `${today}T00:00:00`)
      .eq("payment_status", "paid"),
    supabaseAdmin
      .from("orders")
      .select("total")
      .gte("created_at", new Date(Date.now() - 7 * 86400000).toISOString())
      .eq("payment_status", "paid"),
    supabaseAdmin
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(10),
    supabaseAdmin
      .from("products")
      .select("id", { count: "exact" })
      .eq("status", "available"),
  ]);

  const todayRevenue = (todayOrders.data ?? []).reduce((s, o) => s + o.total, 0);
  const weekRevenue = (weekOrders.data ?? []).reduce((s, o) => s + o.total, 0);

  return {
    todayCount: todayOrders.count ?? 0,
    todayRevenue,
    weekRevenue,
    recentOrders: (recentOrders.data ?? []) as Order[],
    availableProducts: productCount.count ?? 0,
  };
}

const FULFILLMENT_LABELS: Record<string, string> = {
  new: "חדשה",
  packing: "באריזה",
  shipped: "נשלחה",
  delivered: "נמסרה",
};

const FULFILLMENT_COLORS: Record<string, string> = {
  new: "#6B6B6B",
  packing: "#F5C842",
  shipped: "#5A6B4A",
  delivered: "#6B6B6B",
};

/**
 * Unified status for the dashboard list: payment issues take precedence over
 * fulfillment. A failed or pending payment makes the fulfillment state
 * meaningless, so we surface the payment problem instead.
 */
function displayStatus(order: Order): { label: string; color: string } {
  if (order.payment_status === "needs_refund")
    return { label: "דרוש החזר", color: "#B00000" };
  if (order.payment_status === "failed") return { label: "תשלום נכשל", color: "#000000" };
  if (order.payment_status === "pending") return { label: "ממתין תשלום", color: "#6B6B6B" };
  if (order.payment_status === "refunded") return { label: "הוחזר", color: "#6B6B6B" };
  // payment_status === "paid" → fall through to fulfillment
  return {
    label: FULFILLMENT_LABELS[order.fulfillment_status] ?? order.fulfillment_status,
    color: FULFILLMENT_COLORS[order.fulfillment_status] ?? "#6B6B6B",
  };
}

export default async function AdminDashboard() {
  const data = await getDashboardData();

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
          דשבורד
        </h1>
        <p className="text-sm" style={{ color: "#6B6B6B" }}>
          {new Date().toLocaleDateString("he-IL", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "הזמנות היום", value: data.todayCount.toString() },
          { label: "הכנסה היום", value: formatPrice(data.todayRevenue) },
          { label: "הכנסה שבועית", value: formatPrice(data.weekRevenue) },
          { label: "פריטים במלאי", value: data.availableProducts.toString() },
        ].map((stat) => (
          <div
            key={stat.label}
            className="p-5 rounded-xl"
            style={{ backgroundColor: "#FAFAFA" }}
          >
            <p className="text-xs mb-1" style={{ color: "#6B6B6B" }}>{stat.label}</p>
            <p className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)", color: "#000000" }}>
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {/* Quick actions */}
      <div className="flex gap-3">
        <a
          href="/admin/products/new"
          className="px-5 py-2.5 text-sm font-semibold rounded-lg"
          style={{ backgroundColor: "#000000", color: "#FFFFFF", cursor: "pointer" }}
        >
          + הוספת מוצר
        </a>
        <a
          href="/admin/orders"
          className="px-5 py-2.5 text-sm font-semibold rounded-lg border"
          style={{ borderColor: "#ECECEC", cursor: "pointer" }}
        >
          הזמנות
        </a>
      </div>

      {/* GA4 analytics */}
      <AdminGaPanel />

      {/* Recent orders */}
      <div>
        <h2 className="font-semibold mb-4">הזמנות אחרונות</h2>
        <div className="rounded-xl overflow-hidden" style={{ backgroundColor: "#FAFAFA" }}>
          {data.recentOrders.length === 0 ? (
            <p className="p-6 text-sm" style={{ color: "#6B6B6B" }}>אין הזמנות עדיין</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b" style={{ borderColor: "#ECECEC" }}>
                  {["#", "לקוח", "סכום", "סטטוס", "תאריך"].map((h) => (
                    <th key={h} className="text-right p-3 font-medium" style={{ color: "#6B6B6B" }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.recentOrders.map((order) => {
                  const status = displayStatus(order);
                  return (
                    <tr key={order.id} className="border-b last:border-0 hover:bg-[#F5F5F5]" style={{ borderColor: "#ECECEC" }}>
                      <td className="p-3 font-mono">#{order.order_number}</td>
                      <td className="p-3">{order.customer_name}</td>
                      <td className="p-3">{formatPrice(order.total)}</td>
                      <td className="p-3">
                        <span
                          className="px-2 py-0.5 rounded-full text-xs"
                          style={{
                            backgroundColor: status.color + "33",
                            color: status.color,
                          }}
                        >
                          {status.label}
                        </span>
                      </td>
                      <td className="p-3" style={{ color: "#6B6B6B" }}>
                        {new Date(order.created_at).toLocaleDateString("he-IL")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
