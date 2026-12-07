import { supabaseAdmin } from "@/lib/supabaseAdmin";
import type { Coupon } from "@/lib/types";
import CouponsTable from "./CouponsTable";

export const dynamic = "force-dynamic";

export default async function CouponsPage() {
  const { data: coupons } = await supabaseAdmin
    .from("coupons")
    .select("*")
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-6">
      <div>
        <h1
          className="text-2xl font-bold mb-1"
          style={{ fontFamily: "var(--font-syne)" }}
        >
          קופונים
        </h1>
        <p className="text-sm" style={{ color: "#6B6B6B" }}>
          ניהול קודי הנחה לדף התשלום
        </p>
      </div>
      <CouponsTable initialCoupons={(coupons ?? []) as Coupon[]} />
    </div>
  );
}
