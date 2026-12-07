import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  getTaskByOrderId,
  isLionWheelConfigured,
  looksDelivered,
} from "@/lib/lionwheel";

/**
 * GET /api/cron/lionwheel-poll
 *
 * Vercel Cron entry — runs on the schedule in vercel.json (every 10
 * minutes by default). For each order in `shipped` status, asks
 * LionWheel for the current task status. If LionWheel reports the
 * task as delivered, advances our order to `delivered` and stamps
 * `delivered_at`.
 *
 * Auth: Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` when
 * the CRON_SECRET env var is set on the project. We accept that header
 * or require the same token in a `?token=` query param so the endpoint
 * can also be hit manually for debugging.
 *
 * Skipped automatically when LionWheel isn't configured (no API key)
 * — staging environments stay quiet.
 */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const url = new URL(req.url);
    const header = req.headers.get("authorization") ?? "";
    const tokenFromUrl = url.searchParams.get("token") ?? "";
    const headerOk = header === `Bearer ${cronSecret}`;
    const queryOk = tokenFromUrl === cronSecret;
    if (!headerOk && !queryOk) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  if (!isLionWheelConfigured()) {
    return NextResponse.json({ ok: true, skipped: "not_configured" });
  }

  // Only orders we actually shipped via LionWheel — courier filter keeps
  // legacy / manually-tracked orders out of the poll so we don't hit the
  // API with order ids LionWheel has never heard of.
  const { data: orders, error } = await supabaseAdmin
    .from("orders")
    .select("id, courier, tracking_number")
    .eq("fulfillment_status", "shipped")
    .eq("courier", "LionWheel");

  if (error) {
    console.error("[lionwheel-poll] orders query error:", error);
    return NextResponse.json({ error: "DB error" }, { status: 500 });
  }

  if (!orders || orders.length === 0) {
    return NextResponse.json({ ok: true, checked: 0, delivered: 0 });
  }

  let delivered = 0;
  let missing = 0;
  let failed = 0;

  // Sequential rather than parallel — keeps us friendly to LionWheel's
  // (unspecified but probably modest) rate limit, and the work fits
  // comfortably in a single function invocation for the order volumes
  // we have today. Revisit if `orders.length` ever climbs past ~50.
  for (const order of orders) {
    try {
      const task = await getTaskByOrderId(order.id);
      if (!task) {
        missing++;
        console.warn(
          `[lionwheel-poll] LionWheel has no task for order ${order.id} — skipping`
        );
        continue;
      }
      const status = task.status ?? task.status_label;
      if (!looksDelivered(status)) continue;

      const { data: updated, error: updateErr } = await supabaseAdmin
        .from("orders")
        .update({
          fulfillment_status: "delivered",
          delivered_at: new Date().toISOString(),
        })
        .eq("id", order.id)
        .eq("fulfillment_status", "shipped")
        .select("id");

      if (updateErr) {
        failed++;
        console.error(
          `[lionwheel-poll] update failed for order ${order.id}:`,
          updateErr
        );
        continue;
      }
      if (updated && updated.length > 0) {
        delivered++;
        console.log(
          `[lionwheel-poll] order ${order.id} → delivered (status=${JSON.stringify(status)})`
        );
      }
    } catch (err) {
      failed++;
      console.error(
        `[lionwheel-poll] error checking order ${order.id}:`,
        err
      );
    }
  }

  return NextResponse.json({
    ok: true,
    checked: orders.length,
    delivered,
    missing,
    failed,
  });
}
