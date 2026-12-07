import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import ComposeForm from "./ComposeForm";

export default async function AdminNewsletterSendPage() {
  // Count active recipients up front so the admin knows exactly what
  // "send to all" will do before they click. We only count — no PII
  // leaves the server component.
  const { count } = await supabaseAdmin
    .from("newsletter_subscribers")
    .select("id", { count: "exact", head: true })
    .not("confirmed_at", "is", null)
    .is("unsubscribed_at", null);

  const activeCount = count ?? 0;

  return (
    <div className="space-y-6" style={{ maxWidth: "48rem" }}>
      <div>
        <Link
          href="/admin/newsletter"
          className="text-xs hover:underline"
          style={{ color: "#6B6B6B" }}
        >
          ← חזרה לרשימת התפוצה
        </Link>
        <h1
          className="text-2xl font-bold mt-2"
          style={{ fontFamily: "var(--font-syne)" }}
        >
          שליחת דיוור
        </h1>
        <p className="text-sm mt-1" style={{ color: "#6B6B6B" }}>
          {activeCount} נמענים פעילים (אושרו ולא הוסרו)
        </p>
      </div>

      <ComposeForm activeCount={activeCount} />
    </div>
  );
}
