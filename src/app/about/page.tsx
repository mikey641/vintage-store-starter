import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "אודות — Vintage Store",
  description: "הסיפור מאחורי Vintage Store — קולקציית וינטג׳ מובחרת מאיטליה, תאילנד ושווקים מקומיים.",
};

export default function AboutPage() {
  return (
    <>
      <Header />
      <main className="flex-1">
        {/* Hero */}
        <section
          className="py-20 px-4 text-center"
          style={{ backgroundColor: "#000000" }}
        >
          <h1
            className="text-4xl md:text-6xl font-bold text-white mb-4"
            style={{ fontFamily: "var(--font-syne)" }}
          >
            הסיפור שלנו
          </h1>
          <p
            className="text-lg"
            style={{ color: "#CCCCCC", maxWidth: "36rem", margin: "0 auto" }}
          >
            אנחנו לא מוכרים בגדים — אנחנו מוכרים זהות
          </p>
        </section>

        {/* Story */}
        <section
          className="space-y-8"
          style={{ maxWidth: "48rem", margin: "0 auto", padding: "4rem 1rem" }}
        >
          <div className="space-y-4 text-base leading-relaxed" style={{ color: "#6B6B6B" }}>
            <p>
              אנחנו שני חברים שאוהבים אופנה וינטג׳. הקמנו את{" "}
              <strong className="text-[#000000]">Vintage Store</strong> כדי להביא
              לישראל פריטי וינטג׳ ייחודיים משנות ה-90 וה-2000 — בגדים עם סטייל,
              היסטוריה ואופי.
            </p>
            <p>
              כל פריט נבחר ביד, אחד אחד, כדי לוודא שמה שמגיע אליכם הוא באמת שווה.
              אנחנו מאמינים באופנה מקיימת — בגד טוב לא צריך להיות חדש, הוא צריך
              להיות נכון.
            </p>
          </div>

        </section>
      </main>
      <Footer />
    </>
  );
}
