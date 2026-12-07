import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "הצהרת נגישות — Vintage Store",
  description:
    "הצהרת הנגישות של Vintage Store — תקן ישראלי 5568 ו-W3C AA. מידע על ההנגשה באתר ופרטי יצירת קשר.",
};

export default function AccessibilityPage() {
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
            הצהרת נגישות
          </h1>
          <p className="text-sm" style={{ color: "#CCCCCC" }}>
            תאריך עדכון: אפריל 2026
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
          <p>
            Vintage Store שמה לעצמה למטרה לאפשר לכלל האוכלוסייה, כולל לאנשים
            בעלי מוגבלות זו או אחרת, נגישות מלאה לאתר האינטרנט ותכניו. החברה
            מאמינה בזכויות שוות והזדמנויות שוות להפקת אותה תועלת מתכני האתר
            ולכן פועלת לקידום נגישות האתרים הישראלים והפיכתם למתאימים לכלל
            האוכלוסייה בישראל, על פי המצוין בחוק ובתקנות הנגישות.
          </p>

          <section className="space-y-3">
            <h2 className="text-2xl font-bold" style={{ color: "#000000" }}>
              הנגשת האתר
            </h2>
            <p>
              הנגשת האתר מתבצעת מתוך שאיפה לעמוד בתקן הישראלי לנגישות 5568
              והנחיות גוף התקינה הבין-לאומי W3C לרמה AA.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-2xl font-bold" style={{ color: "#000000" }}>
              היכן מפעילים את ההנגשה באתר?
            </h2>
            <p>
              בפינה הימנית התחתונה באתר{" "}
              <span style={{ direction: "ltr", display: "inline-block" }}>
                example.com
              </span>{" "}
              נמצא כפתור &ldquo;הנגשה&rdquo;. בעת הקלקה על כפתור זה, יפתח
              תפריט המציע לגולש את מגוון סוגי ההנגשות האפשריים באתר. לאחר
              בחירת סוג ההנגשה הרצוי, והקלקה עליו, ייטען האתר במצב המונגש.
              להפסקת ההנגשה, יש ללחוץ על &ldquo;בטל הנגשה&rdquo; המופיע גם הוא
              בתפריט.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-2xl font-bold" style={{ color: "#000000" }}>
              התאמות עיקריות
            </h2>
            <ul className="space-y-2 list-disc mr-6">
              <li>
                <strong>צבעים:</strong> שינוי ניגודיות צבעים על בסיס רקע כהה
                ו/או בהיר. התאמת האתר לעיוורי צבעים.
              </li>
              <li>
                <strong>מקלדת:</strong> מתן אפשרות ניווט על ידי המקלדת.
              </li>
              <li>
                <strong>תוכן האתר:</strong> הנגשת התמונות באתר, הנגשת תפריטים
                באתר, הגדלת הפונט למספר גדלים שונים, התאמת האתר עבור טכנולוגיות
                מסייעות, הצהרת נגישות.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-2xl font-bold" style={{ color: "#000000" }}>
              משוב גולשים
            </h2>
            <p>
              צוות Vintage Store שואף לתת לכל לקוחותיו את השירות הטוב ביותר.
              במידה ובמהלך הגלישה נתקלתם בכל זאת במגבלה שהפריעה לגלישה או מנעה
              אותה לחלוטין, נשמח לשמוע על כך! אנא ידעו אותנו באמצעות וואטסאפ או
              אימייל.
            </p>
            <p>
              האתר נבדק בקורא מסך מסוג NVDA והינו מותאם לגלישה בדפדפנים
              הנפוצים (כרום, מוזילה, אדג׳). השירות ניתן ללקוח דרך האתר עצמו.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-2xl font-bold" style={{ color: "#000000" }}>
              פרטי רכז/ת נגישות
            </h2>
            <p>למידע נוסף בנושא, ניתן לפנות אלינו:</p>
            <ul className="space-y-1 list-none">
              <li>
                <strong>טלפון:</strong>{" "}
                <a
                  href="tel:+972500000000"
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

          <section className="space-y-3">
            <h2 className="text-2xl font-bold" style={{ color: "#000000" }}>
              המנגיש
            </h2>
            <p>
              תהליך ההנגשה בוצע באמצעות תוסף{" "}
              <a
                href="https://www.nagish.li"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
                style={{ color: "#000000" }}
              >
                נגיש לי
              </a>
              .
            </p>
          </section>
        </article>
      </main>
      <Footer />
    </>
  );
}
