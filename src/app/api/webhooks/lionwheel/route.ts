import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { rateLimitOrDeny } from "@/lib/rateLimit";

/**
 * POST /api/webhooks/lionwheel?token=<shared-secret>
 *
 * Configured in the LionWheel dashboard at
 * https://members.lionwheel.com/organization/edit?tab=api so the
 * carrier pings us when a task changes state. Today we only react to
 * "delivered"/"completed" — auto-advancing the matching order's
 * fulfillment_status to `delivered` and stamping `delivered_at`.
 *
 * Auth model: LionWheel doesn't sign webhook bodies, so we use a
 * pre-shared secret in the query string. Pick a long random string,
 * set it as LIONWHEEL_WEBHOOK_TOKEN in Vercel, and paste the same
 * value into the `?token=` portion of the webhook URL in LionWheel.
 *
 * Idempotency: re-deliveries of the same payload no-op once the order
 * is already in `delivered`.
 */
export async function POST(req: NextRequest) {
  const limited = rateLimitOrDeny(req, {
    bucket: "lionwheel-webhook",
    limit: 240,
    windowMs: 60 * 1000,
  });
  if (limited) return limited;

  const url = new URL(req.url);
  const tokenFromUrl = url.searchParams.get("token");
  const expected = process.env.LIONWHEEL_WEBHOOK_TOKEN;
  if (!expected) {
    console.error(
      "[lionwheel-webhook] LIONWHEEL_WEBHOOK_TOKEN is not set — rejecting"
    );
    return NextResponse.json(
      { error: "Server misconfigured" },
      { status: 500 }
    );
  }
  if (tokenFromUrl !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = await req.text();
  console.log("[lionwheel-webhook] payload:", raw);

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    // Form-encoded fallback, in case LionWheel sends application/x-www-form-urlencoded
    const params = new URLSearchParams(raw);
    payload = Object.fromEntries(params.entries()) as Record<string, unknown>;
  }

  const originalOrderId =
    pickString(payload, "original_order_id") ||
    pickString(payload, "originalOrderId");
  const taskId = pickString(payload, "task_id") || pickString(payload, "taskId");
  const publicId = pickString(payload, "public_id") || pickString(payload, "publicId");

  if (!originalOrderId && !publicId && !taskId) {
    console.warn(
      "[lionwheel-webhook] payload missing original_order_id/public_id/task_id — ignoring"
    );
    return NextResponse.json({ ok: true, kind: "ignored" });
  }

  // LionWheel sends status as either a numeric code or a human-readable
  // name depending on the integration. We accept both — any sign the
  // task is finished triggers the delivered transition.
  const statusValue =
    payload.status ?? payload.task_status ?? payload.state ?? null;
  const isDelivered = looksDelivered(statusValue);

  if (!isDelivered) {
    console.log(
      `[lionwheel-webhook] task ${publicId ?? taskId} status=${JSON.stringify(statusValue)} — not 'delivered', no-op`
    );
    return NextResponse.json({ ok: true, kind: "noop" });
  }

  // original_order_id is our authoritative key. If the webhook didn't
  // include it we can't safely match the order — log and bail.
  if (!originalOrderId) {
    console.warn(
      "[lionwheel-webhook] delivered status but no original_order_id — cannot match an order"
    );
    return NextResponse.json({ ok: true, kind: "no_order_id" });
  }

  // Look up + advance. The conditional .eq('fulfillment_status', 'shipped')
  // makes this idempotent: a duplicate webhook delivery for an order
  // that's already 'delivered' is a no-op.
  const { data: updated, error } = await supabaseAdmin
    .from("orders")
    .update({
      fulfillment_status: "delivered",
      delivered_at: new Date().toISOString(),
    })
    .eq("id", originalOrderId)
    .eq("fulfillment_status", "shipped")
    .select("id");

  if (error) {
    console.error("[lionwheel-webhook] order update error:", error);
    return NextResponse.json(
      { error: "Order update failed" },
      { status: 500 }
    );
  }

  if (!updated || updated.length === 0) {
    console.log(
      `[lionwheel-webhook] order ${originalOrderId} not in 'shipped' state — no-op`
    );
    return NextResponse.json({ ok: true, kind: "no_transition" });
  }

  console.log(
    `[lionwheel-webhook] order ${originalOrderId} → delivered`
  );
  return NextResponse.json({ ok: true, kind: "delivered" });
}

function pickString(obj: Record<string, unknown>, key: string): string | null {
  const v = obj[key];
  if (typeof v === "string" && v.length > 0) return v;
  if (typeof v === "number") return String(v);
  return null;
}

// LionWheel's status field can be a number (0-10) or a string slug.
// We treat anything that semantically means "done" as delivered. If
// LionWheel later refines their codes, drop a sample payload from the
// logs and we'll tighten this.
function looksDelivered(status: unknown): boolean {
  if (status == null) return false;
  if (typeof status === "number") {
    // Per LionWheel docs the "completed" code is typically 6; we accept
    // 6 + 5 (delivered) defensively. Other carriers vary.
    return status === 5 || status === 6;
  }
  if (typeof status === "string") {
    const s = status.toLowerCase();
    return (
      s.includes("delivered") ||
      s.includes("completed") ||
      s.includes("done") ||
      s.includes("נמסר") // Hebrew "delivered"
    );
  }
  return false;
}
