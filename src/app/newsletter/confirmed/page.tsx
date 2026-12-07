import Link from "next/link";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "אישור הרשמה - Vintage Store",
  robots: { index: false, follow: false },
};

// `err` arrives as ?err=1 when the confirm endpoint couldn't match the
// token (expired, already-used, or malformed). Rendering both outcomes
// from one route keeps the URL space clean and avoids a second round
// trip — `searchParams` is a Promise in Next 16.
export default async function NewsletterConfirmedPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string }>;
}) {
  const { err } = await searchParams;
  const failed = err === "1";

  return (
    <>
      <Header />
      <main className="flex-1">
        <section
          className="py-16 px-4 text-center"
          style={{ backgroundColor: "#000000" }}
        >
          <h1
            className="text-4xl md:text-5xl font-bold text-white mb-2"
            style={{ fontFamily: "var(--font-syne)" }}
          >
            {failed ? "לא הצלחנו לאשר" : "ההרשמה אושרה"}
          </h1>
          <p className="text-sm" style={{ color: "#CCCCCC" }}>
            {failed
              ? "הקישור אינו תקף או שכבר נעשה בו שימוש"
              : "תודה שהצטרפתם לרשימת התפוצה"}
          </p>
        </section>

        <article
          className="space-y-6 text-base leading-relaxed"
          style={{
            maxWidth: "36rem",
            margin: "0 auto",
            padding: "3rem 1rem",
            color: "#333333",
            textAlign: "center",
          }}
        >
          {failed ? (
            <p>
              אם נרשמתם לאחרונה, נסו שוב את הקישור מהמייל האחרון שקיבלתם. אם
              הבעיה נמשכת, אפשר להירשם מחדש מדף הבית ותישלח הודעת אישור
              חדשה.
            </p>
          ) : (
            <p>
              כתובת האימייל שלכם אומתה. נעדכן אתכם כשקולקציות חדשות יעלו
              לאתר.
            </p>
          )}

          <Link
            href="/"
            className="inline-block px-6 py-3 rounded-lg text-sm font-semibold text-white hover:opacity-90 transition-opacity"
            style={{ backgroundColor: "#000000" }}
          >
            חזרה לדף הבית
          </Link>
        </article>
      </main>
      <Footer />
    </>
  );
}
