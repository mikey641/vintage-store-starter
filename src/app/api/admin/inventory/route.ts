import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";

/**
 * POST /api/admin/inventory
 *
 * Create a new inventory batch. Costs arrive from the form as shekels
 * and are stored as agorot to match the rest of the DB.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const {
      source,
      supplier,
      date_received,
      total_kg,
      total_pieces,
      total_cost,
      shipping_cost,
      customs_cost,
      notes,
    } = body as Record<string, string>;

    if (!source) {
      return NextResponse.json({ error: "Missing source" }, { status: 400 });
    }

    const toAgorot = (v: string) =>
      v ? Math.round(parseFloat(v) * 100) : null;

    const insert = {
      source,
      supplier: supplier || null,
      date_received: date_received || null,
      total_kg: total_kg ? parseFloat(total_kg) : null,
      total_pieces: total_pieces ? parseInt(total_pieces, 10) : null,
      total_cost: toAgorot(total_cost),
      shipping_cost: toAgorot(shipping_cost),
      customs_cost: toAgorot(customs_cost),
      notes: notes || null,
    };

    const { data, error } = await supabaseAdmin
      .from("inventory_batches")
      .insert(insert)
      .select()
      .single();
    if (error) throw error;

    return NextResponse.json(data, { status: 201 });
  } catch (err) {
    console.error("Inventory create error:", err);
    return NextResponse.json(
      { error: "Failed to create inventory batch" },
      { status: 500 }
    );
  }
}
