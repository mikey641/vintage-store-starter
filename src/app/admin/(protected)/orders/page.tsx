import { supabaseAdmin } from "@/lib/supabaseAdmin";
import type { Order, OrderRefund, Product } from "@/lib/types";
import OrdersTable from "./OrdersTable";

export default async function AdminOrdersPage() {
  const { data: ordersData } = await supabaseAdmin
    .from("orders")
    .select("*")
    .order("created_at", { ascending: false });
  const orders: Order[] = ordersData ?? [];

  // Collect every product id referenced by any order and fetch them in one
  // round trip. We keep a Map so the client can resolve ids → product details
  // without doing per-row fetches.
  const allIds = Array.from(new Set(orders.flatMap((o) => o.items ?? [])));
  let productsById: Record<string, Product> = {};
  if (allIds.length > 0) {
    const { data: productsData } = await supabaseAdmin
      .from("products")
      .select("id, title_he, price, images, size, brand, storage_location")
      .in("id", allIds);
    productsById = Object.fromEntries(
      (productsData ?? []).map((p) => [p.id, p as Product])
    );
  }

  // Refund history grouped by order_id. The expanded order panel shows
  // each prior credit note + summed total so admin sees "₪50 / ₪100
  // refunded" at a glance.
  const orderIds = orders.map((o) => o.id);
  let refundsByOrderId: Record<string, OrderRefund[]> = {};
  if (orderIds.length > 0) {
    const { data: refundsData } = await supabaseAdmin
      .from("order_refunds")
      .select("*")
      .in("order_id", orderIds)
      .order("created_at", { ascending: true });
    refundsByOrderId = (refundsData ?? []).reduce<Record<string, OrderRefund[]>>(
      (acc, r) => {
        const list = acc[r.order_id] ?? [];
        list.push(r as OrderRefund);
        acc[r.order_id] = list;
        return acc;
      },
      {}
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold" style={{ fontFamily: "var(--font-syne)" }}>
        הזמנות ({orders.length})
      </h1>

      <OrdersTable
        orders={orders}
        productsById={productsById}
        refundsByOrderId={refundsByOrderId}
      />
    </div>
  );
}
