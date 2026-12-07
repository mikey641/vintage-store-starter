import Link from "next/link";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "הסרה מרשימת תפוצה - Vintage Store",
  robots: { index: false, follow: false },
};

export default async function NewsletterUnsubscribedPage({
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
            {failed ? "לא הצלחנו להסיר" : "הוסרתם מרשימת התפוצה"}
          </h1>
          <p className="text-sm" style={{ color: "#CCCCCC" }}>
            {failed
              ? "הקישור אינו תקף"
              : "לא נשלח אליכם יותר דיוור שיווקי"}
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
              יכול להיות שהקישור פג תוקף או שהוחלף. אם ברצונכם להפסיק לקבל
              מייל, אפשר לפנות אלינו ב-
              <a
                href="mailto:hello@example.com"
                style={{ color: "#000000", textDecoration: "underline" }}
              >
                hello@example.com
              </a>{" "}
              ונסיר אתכם ידנית.
            </p>
          ) : (
            <p>
              ההסרה בוצעה. תמיד ניתן להירשם מחדש מדף הבית אם תרצו לקבל עדכונים
              על קולקציות חדשות בעתיד.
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
