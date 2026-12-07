"use client";

import { Fragment, useState } from "react";
import Image from "next/image";
import { formatPrice, formatAgorot } from "@/lib/utils";
import type {
  Order,
  OrderRefund,
  Product,
  ShippingAddress,
  PickupAddress,
} from "@/lib/types";
import OrderActions from "@/components/admin/OrderActions";
import RefundModal from "./RefundModal";

const REFUND_MODE_LABELS: Record<string, string> = {
  full: "מלא",
  items: "פריטים",
  amount: "סכום",
};

function isPickupAddr(
  addr: ShippingAddress | PickupAddress
): addr is PickupAddress {
  return (addr as PickupAddress).delivery_method === "pickup";
}

const FULFILLMENT_LABELS: Record<string, string> = {
  new: "חדשה",
  packing: "באריזה",
  shipped: "נשלחה",
  delivered: "נמסרה",
};

// Muted earthy palette matched to the site's visual identity — amber for
// in-progress, olive for success, rust for failure, slate for in-transit.
// `22` suffix = ~13% alpha for pill backgrounds.
const PAYMENT_COLORS: Record<string, { bg: string; fg: string }> = {
  pending:       { bg: "#9B7A3A22", fg: "#9B7A3A" },
  paid:          { bg: "#5A6B4A22", fg: "#5A6B4A" },
  failed:        { bg: "#8B4A3A22", fg: "#8B4A3A" },
  refunded:      { bg: "#6B6B6B22", fg: "#6B6B6B" },
  needs_refund:  { bg: "#B0000022", fg: "#B00000" },
};

const FULFILLMENT_COLORS: Record<string, { bg: string; fg: string }> = {
  new:       { bg: "#6B6B6B22", fg: "#6B6B6B" },
  packing:   { bg: "#9B7A3A22", fg: "#9B7A3A" },
  shipped:   { bg: "#4A6B7A22", fg: "#4A6B7A" },
  delivered: { bg: "#5A6B4A22", fg: "#5A6B4A" },
};

const PAYMENT_LABELS: Record<string, string> = {
  pending: "ממתין",
  paid: "שולם",
  failed: "נכשל",
  refunded: "הוחזר",
  needs_refund: "דרוש החזר",
};

interface Props {
  orders: Order[];
  productsById: Record<string, Product>;
  refundsByOrderId: Record<string, OrderRefund[]>;
}

export default function OrdersTable({
  orders,
  productsById,
  refundsByOrderId,
}: Props) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [refundFor, setRefundFor] = useState<string | null>(null);

  function toggle(id: string) {
    setExpanded((cur) => (cur === id ? null : id));
  }

  const refundOrder = refundFor ? orders.find((o) => o.id === refundFor) : null;
  const refundAlreadyDone = refundOrder
    ? (refundsByOrderId[refundOrder.id] ?? []).reduce(
        (s, r) => s + (r.amount ?? 0),
        0
      )
    : 0;

  if (orders.length === 0) {
    return (
      <div
        className="rounded-xl p-10 text-center text-sm"
        style={{ backgroundColor: "#FAFAFA", color: "#6B6B6B" }}
      >
        אין הזמנות עדיין
      </div>
    );
  }

  return (
    <div className="rounded-xl overflow-x-auto" style={{ backgroundColor: "#FAFAFA" }}>
      <table className="w-full text-sm min-w-[800px]">
        <thead>
          <tr className="border-b" style={{ borderColor: "#ECECEC" }}>
            {["", "#", "לקוח", "טלפון", "פריטים", "סכום", "תשלום", "סטטוס", "תאריך", "פעולות"].map(
              (h, i) => (
                <th
                  key={i}
                  className="text-right p-3 font-medium"
                  style={{ color: "#6B6B6B" }}
                >
                  {h}
                </th>
              )
            )}
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => {
            const items = (order.items ?? [])
              .map((id) => productsById[id])
              .filter(Boolean);
            const missingCount = (order.items?.length ?? 0) - items.length;
            const isOpen = expanded === order.id;

            return (
              <Fragment key={order.id}>
                <tr
                  className="border-b hover:bg-[#F5F5F5] cursor-pointer"
                  style={{ borderColor: "#ECECEC" }}
                  onClick={() => toggle(order.id)}
                >
                  <td className="p-3 w-8 text-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle(order.id);
                      }}
                      aria-expanded={isOpen}
                      aria-controls={`order-details-${order.id}`}
                      aria-label={isOpen ? "סגור פרטי הזמנה" : "פתח פרטי הזמנה"}
                      style={{
                        background: "transparent",
                        border: "none",
                        cursor: "pointer",
                        color: "#6B6B6B",
                        padding: "0.25rem 0.5rem",
                        lineHeight: 1,
                      }}
                    >
                      {isOpen ? "▼" : "◀"}
                    </button>
                  </td>
                  <td className="p-3 font-mono">#{order.order_number}</td>
                  <td className="p-3">
                    <p className="font-medium">{order.customer_name}</p>
                    <p className="text-xs" style={{ color: "#6B6B6B" }}>
                      {isPickupAddr(order.shipping_address)
                        ? "איסוף עצמי"
                        : order.shipping_address.city}
                    </p>
                  </td>
                  <td className="p-3 font-mono text-xs">{order.customer_phone}</td>
                  <td className="p-3">
                    {/* Thumbnail stack — quick visual preview without expanding */}
                    <div className="flex items-center gap-1">
                      {items.slice(0, 3).map((p) => (
                        <div
                          key={p.id}
                          className="relative w-8 h-10 rounded overflow-hidden bg-[#F5F5F5] border"
                          style={{ borderColor: "#ECECEC" }}
                        >
                          {p.images?.[0] && (
                            <Image
                              src={p.images[0]}
                              alt={p.title_he}
                              fill
                              className="object-cover"
                              sizes="32px"
                            />
                          )}
                        </div>
                      ))}
                      {items.length > 3 && (
                        <span className="text-xs ml-1" style={{ color: "#6B6B6B" }}>
                          +{items.length - 3}
                        </span>
                      )}
                      {items.length === 0 && (
                        <span className="text-xs" style={{ color: "#6B6B6B" }}>
                          {order.items?.length ?? 0}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3">{formatPrice(order.total)}</td>
                  <td className="p-3">
                    <span
                      className="px-2 py-0.5 rounded-full text-xs"
                      style={{
                        backgroundColor: PAYMENT_COLORS[order.payment_status]?.bg ?? "#6B6B6B22",
                        color: PAYMENT_COLORS[order.payment_status]?.fg ?? "#000000",
                      }}
                    >
                      {PAYMENT_LABELS[order.payment_status]}
                    </span>
                  </td>
                  <td className="p-3">
                    <span
                      className="px-2 py-0.5 rounded-full text-xs"
                      style={{
                        backgroundColor: FULFILLMENT_COLORS[order.fulfillment_status]?.bg ?? "#6B6B6B22",
                        color: FULFILLMENT_COLORS[order.fulfillment_status]?.fg ?? "#6B6B6B",
                      }}
                    >
                      {FULFILLMENT_LABELS[order.fulfillment_status]}
                    </span>
                  </td>
                  <td className="p-3 text-xs" style={{ color: "#6B6B6B" }}>
                    {new Date(order.created_at).toLocaleDateString("he-IL")}
                  </td>
                  <td className="p-3" onClick={(e) => e.stopPropagation()}>
                    <OrderActions order={order} />
                  </td>
                </tr>

                {isOpen && (
                  <tr
                    id={`order-details-${order.id}`}
                    className="border-b"
                    style={{ borderColor: "#ECECEC", backgroundColor: "#F5F5F5" }}
                  >
                    <td colSpan={10} className="p-5">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        {/* Items */}
                        <div className="md:col-span-2 space-y-3">
                          <h3 className="font-semibold text-xs uppercase tracking-wide" style={{ color: "#6B6B6B" }}>
                            פריטים בהזמנה
                          </h3>
                          <div className="space-y-2">
                            {items.map((p) => (
                              <div
                                key={p.id}
                                className="flex items-center gap-3 p-3 rounded-lg"
                                style={{ backgroundColor: "#FFFFFF" }}
                              >
                                <div className="relative w-12 h-16 rounded overflow-hidden bg-[#F5F5F5] flex-shrink-0">
                                  {p.images?.[0] && (
                                    <Image
                                      src={p.images[0]}
                                      alt={p.title_he}
                                      fill
                                      className="object-cover"
                                      sizes="48px"
                                    />
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="font-medium truncate">{p.title_he}</p>
                                  <p className="text-xs" style={{ color: "#6B6B6B" }}>
                                    {[p.brand, p.size].filter(Boolean).join(" • ") || "—"}
                                  </p>
                                </div>
                                {p.storage_location && (
                                  <span
                                    className="px-2 py-0.5 rounded-md text-xs font-mono font-semibold flex-shrink-0"
                                    dir="ltr"
                                    title="מיקום במחסן"
                                    style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
                                  >
                                    📦 {p.storage_location}
                                  </span>
                                )}
                                <div className="text-sm font-semibold">
                                  {formatPrice(p.price)}
                                </div>
                              </div>
                            ))}
                            {missingCount > 0 && (
                              <p className="text-xs italic" style={{ color: "#000000" }}>
                                {missingCount} פריט(ים) לא נמצאו — ייתכן שנמחקו
                              </p>
                            )}
                          </div>

                          {/* Totals */}
                          <div
                            className="pt-3 mt-3 border-t space-y-1 text-sm"
                            style={{ borderColor: "#ECECEC" }}
                          >
                            <div className="flex justify-between">
                              <span style={{ color: "#6B6B6B" }}>סכום ביניים</span>
                              <span>{formatPrice(order.subtotal)}</span>
                            </div>
                            {!!order.discount_amount && order.discount_amount > 0 && (
                              <div className="flex justify-between">
                                <span style={{ color: "#6B6B6B" }}>
                                  הנחה
                                  {order.coupon_code ? (
                                    <span
                                      className="font-mono ml-1"
                                      dir="ltr"
                                      style={{ color: "#333333" }}
                                    >
                                      ({order.coupon_code})
                                    </span>
                                  ) : null}
                                </span>
                                <span style={{ color: "#5A6B4A" }}>
                                  −{formatPrice(order.discount_amount)}
                                </span>
                              </div>
                            )}
                            <div className="flex justify-between">
                              <span style={{ color: "#6B6B6B" }}>משלוח</span>
                              <span>{formatPrice(order.shipping_cost)}</span>
                            </div>
                            <div className="flex justify-between font-bold pt-1">
                              <span>סה״כ</span>
                              <span>{formatPrice(order.total)}</span>
                            </div>
                          </div>
                        </div>

                        {/* Customer + shipping */}
                        <div className="space-y-3">
                          <h3 className="font-semibold text-xs uppercase tracking-wide" style={{ color: "#6B6B6B" }}>
                            פרטי לקוח
                          </h3>
                          <div
                            className="p-3 rounded-lg text-sm space-y-2"
                            style={{ backgroundColor: "#FFFFFF" }}
                          >
                            <div>
                              <p className="font-medium">{order.customer_name}</p>
                              <p className="text-xs" dir="ltr" style={{ color: "#6B6B6B" }}>
                                {order.customer_phone}
                              </p>
                              {order.customer_email && (
                                <p className="text-xs" dir="ltr" style={{ color: "#6B6B6B" }}>
                                  {order.customer_email}
                                </p>
                              )}
                            </div>
                            <div className="pt-2 border-t" style={{ borderColor: "#ECECEC" }}>
                              <p className="text-xs mb-1" style={{ color: "#6B6B6B" }}>
                                {isPickupAddr(order.shipping_address)
                                  ? "נקודת איסוף"
                                  : "כתובת משלוח"}
                              </p>
                              {isPickupAddr(order.shipping_address) ? (
                                <p className="text-sm">איסוף עצמי בתיאום</p>
                              ) : (
                                <>
                                  <p className="text-sm">
                                    {order.shipping_address.street}
                                    {order.shipping_address.house_number
                                      ? ` ${order.shipping_address.house_number}`
                                      : ""}
                                    {order.shipping_address.apartment
                                      ? `, דירה ${order.shipping_address.apartment}`
                                      : ""}
                                  </p>
                                  <p className="text-sm">
                                    {order.shipping_address.city}
                                    {order.shipping_address.postal_code
                                      ? ` ${order.shipping_address.postal_code}`
                                      : ""}
                                  </p>
                                </>
                              )}
                            </div>
                            {order.notes && (
                              <div className="pt-2 border-t" style={{ borderColor: "#ECECEC" }}>
                                <p className="text-xs mb-1" style={{ color: "#6B6B6B" }}>
                                  הערות
                                </p>
                                <p className="text-sm">{order.notes}</p>
                              </div>
                            )}
                          </div>

                          {order.tracking_number && (
                            <div
                              className="p-3 rounded-lg text-xs"
                              style={{ backgroundColor: "#FFFFFF" }}
                            >
                              <p className="mb-1" style={{ color: "#6B6B6B" }}>מספר מעקב</p>
                              <p className="font-mono" dir="ltr">{order.tracking_number}</p>
                              {order.courier && (
                                <p style={{ color: "#6B6B6B" }}>{order.courier}</p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Refunds section — history + new refund button.
                          Hidden when the order isn't payable in the first
                          place (still pending, failed, etc.). */}
                      {(order.payment_status === "paid" ||
                        order.payment_status === "refunded" ||
                        (refundsByOrderId[order.id]?.length ?? 0) > 0) && (
                        <RefundSection
                          order={order}
                          refunds={refundsByOrderId[order.id] ?? []}
                          onOpen={() => setRefundFor(order.id)}
                        />
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>

      {refundOrder && (
        <RefundModal
          order={refundOrder}
          productsById={productsById}
          alreadyRefunded={refundAlreadyDone}
          onClose={() => setRefundFor(null)}
        />
      )}
    </div>
  );
}

function RefundSection({
  order,
  refunds,
  onOpen,
}: {
  order: Order;
  refunds: OrderRefund[];
  onOpen: () => void;
}) {
  const total = refunds.reduce((s, r) => s + r.amount, 0);
  const remaining = order.total - total;
  const fullyRefunded = remaining <= 0;

  return (
    <div
      className="mt-6 pt-5 border-t"
      style={{ borderColor: "#ECECEC" }}
    >
      <div className="flex items-center justify-between mb-3">
        <h3
          className="font-semibold text-xs uppercase tracking-wide"
          style={{ color: "#6B6B6B" }}
        >
          זיכויים
          {total > 0 && (
            <span className="ml-2 normal-case" style={{ color: "#000000" }}>
              ({formatAgorot(total)} / {formatAgorot(order.total)})
            </span>
          )}
        </h3>
        {order.payment_status === "paid" && !fullyRefunded && (
          <button
            type="button"
            onClick={onOpen}
            className="text-xs px-3 py-1.5 rounded border hover:bg-black hover:text-white"
            style={{ borderColor: "#ECECEC" }}
          >
            זיכוי חדש
          </button>
        )}
      </div>
      {refunds.length === 0 ? (
        <p className="text-sm" style={{ color: "#6B6B6B" }}>
          אין זיכויים
        </p>
      ) : (
        <div className="space-y-2">
          {refunds.map((r) => (
            <div
              key={r.id}
              className="flex items-center gap-3 p-3 rounded-lg text-sm"
              style={{ backgroundColor: "#FFFFFF" }}
            >
              <span
                className="px-2 py-0.5 rounded-full text-xs flex-shrink-0"
                style={{ backgroundColor: "#5A6B4A22", color: "#5A6B4A" }}
              >
                {REFUND_MODE_LABELS[r.mode] ?? r.mode}
              </span>
              <span className="font-semibold tabular-nums flex-shrink-0">
                {formatAgorot(r.amount)}
              </span>
              <span className="flex-1 min-w-0 truncate" style={{ color: "#6B6B6B" }}>
                {r.reason || "—"}
              </span>
              {r.sumit_transaction_id && (
                <span
                  className="text-xs font-mono flex-shrink-0"
                  dir="ltr"
                  style={{ color: "#5A6B4A" }}
                  title="מזהה תנועת החזר בכרטיס (Sumit)"
                >
                  ↩ {r.sumit_transaction_id}
                </span>
              )}
              {r.return_tracking_link && (
                <a
                  href={r.return_tracking_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs flex-shrink-0 underline"
                  style={{ color: "#4A6B7A" }}
                  title={
                    r.return_public_id
                      ? `משלוח החזרה ${r.return_public_id}`
                      : "משלוח החזרה"
                  }
                >
                  מעקב החזרה ↗
                </a>
              )}
              <span
                className="text-xs flex-shrink-0"
                style={{ color: "#6B6B6B" }}
              >
                {new Date(r.created_at).toLocaleDateString("he-IL")}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
