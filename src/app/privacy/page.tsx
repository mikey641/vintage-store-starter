import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "מדיניות פרטיות — Vintage Store",
  description:
    "מדיניות הפרטיות של Vintage Store — איזה מידע אנו אוספים, כיצד אנו משתמשים בו, ואיך לבקש מחיקה.",
};

export default function PrivacyPage() {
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
            מדיניות פרטיות
          </h1>
          <p className="text-sm" style={{ color: "#CCCCCC" }}>
            מדיניות פרטיות ועוגיות — אפריל 2026
          </p>
        </section>

        <article
          className="space-y-6 text-base leading-relaxed"
          style={{
            maxWidth: "48rem",
            margin: "0 auto",
            padding: "3rem 1rem",
            color: "#333333",
          }}
        >
          <section className="space-y-4">
            <p>אנו מכבדים את פרטיותך ומחויבים להגן על המידע האישי שלך.</p>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold" style={{ color: "#000000" }}>
              מידע שאנו אוספים
            </h2>
            <ul className="space-y-2 list-disc mr-6">
              <li>
                פרטים שאתה מוסר בעת הזמנה: שם, טלפון, אימייל, כתובת למשלוח.
              </li>
              <li>
                מידע גלישה אנונימי באמצעות Google Analytics (עמודים שנצפו, זמן
                שהייה, מקור הגעה). מידע זה אינו מזהה אותך אישית.
              </li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold" style={{ color: "#000000" }}>
              שימוש במידע
            </h2>
            <ul className="space-y-2 list-disc mr-6">
              <li>
                פרטי ההזמנה משמשים לצורך עיבוד ההזמנה, משלוח ויצירת קשר בלבד.
              </li>
              <li>
                נתוני Google Analytics משמשים לשיפור חוויית הגלישה באתר בלבד.
              </li>
              <li>
                איננו מוכרים, משתפים או מעבירים את המידע שלך לצדדים שלישיים,
                למעט לצורך עיבוד תשלומים (Sumit/Upay) ומשלוח (YDM).
              </li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold" style={{ color: "#000000" }}>
              עוגיות (Cookies)
            </h2>
            <ul className="space-y-2 list-disc mr-6">
              <li>
                האתר משתמש בעוגיות של Google Analytics לצורך ניתוח נתוני גלישה.
              </li>
              <li>בביקור הראשון באתר תוצג לך בקשה לאישור שימוש בעוגיות.</li>
              <li>באפשרותך לסרב, והאתר ימשיך לפעול כרגיל ללא מעקב.</li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold" style={{ color: "#000000" }}>
              זכויותיך
            </h2>
            <ul className="space-y-2 list-disc mr-6">
              <li>הנך רשאי/ת לבקש לעיין במידע האישי שנשמר אצלנו.</li>
              <li>הנך רשאי/ת לבקש מחיקת המידע האישי שלך.</li>
              <li>לכל בקשה ניתן לפנות אלינו בוואטסאפ או באימייל.</li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold" style={{ color: "#000000" }}>
              פרטי כרטיס אשראי
            </h2>
            <p>
              איננו שומרים פרטי כרטיס אשראי. התשלום מתבצע בדף מאובטח של חברת
              הסליקה (Sumit/Upay) העומדת בתקן PCI DSS.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold" style={{ color: "#000000" }}>
              יצירת קשר
            </h2>
            <p>לשאלות בנוגע למדיניות הפרטיות ניתן לפנות אלינו:</p>
            <ul className="space-y-1 list-none">
              <li>
                <strong>וואטסאפ:</strong>{" "}
                <a
                  href="https://wa.me/972500000000"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                  style={{ color: "#000000" }}
                >
                  050-000-0000
                </a>
              </li>
              <li>
                <strong>אימייל:</strong>{" "}
                <a
                  href="mailto:hello@example.com"
                  className="hover:underline"
                  style={{ color: "#000000" }}
                >
                  hello@example.com
                </a>
              </li>
            </ul>
          </section>
        </article>
      </main>
      <Footer />
    </>
  );
}
