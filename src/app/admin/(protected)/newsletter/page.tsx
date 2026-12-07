import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import NewsletterList from "./NewsletterList";

interface Subscriber {
  id: string;
  email: string;
  source: string;
  consent_at: string;
  created_at: string;
  confirmed_at: string | null;
  unsubscribed_at: string | null;
}

export default async function AdminNewsletterPage() {
  const { data } = await supabaseAdmin
    .from("newsletter_subscribers")
    .select(
      "id, email, source, consent_at, created_at, confirmed_at, unsubscribed_at",
    )
    .order("created_at", { ascending: false });
  const subscribers: Subscriber[] = data ?? [];

  const active = subscribers.filter(
    (s) => s.confirmed_at && !s.unsubscribed_at,
  ).length;
  const pending = subscribers.filter(
    (s) => !s.confirmed_at && !s.unsubscribed_at,
  ).length;
  const unsubscribed = subscribers.filter((s) => s.unsubscribed_at).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="text-2xl font-bold"
            style={{ fontFamily: "var(--font-syne)" }}
          >
            רשימת תפוצה
          </h1>
          <p className="text-sm mt-1" style={{ color: "#6B6B6B" }}>
            {active} פעילים · {pending} ממתינים · {unsubscribed} הוסרו
          </p>
        </div>
        <Link
          href="/admin/newsletter/send"
          className="px-4 py-2 text-sm font-semibold rounded-lg text-white hover:opacity-90 transition-opacity"
          style={{ backgroundColor: "#000000" }}
        >
          שליחת דיוור
        </Link>
      </div>
      <NewsletterList subscribers={subscribers} />
    </div>
  );
}
