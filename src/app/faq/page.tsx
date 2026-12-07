import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "משלוחים והחזרות — Vintage Store",
  description: "מידע על משלוחים, איסוף עצמי, החלפות והחזרות, ביטול עסקה ואפשרויות תשלום.",
};

export default function ShippingReturnsPage() {
  return (
    <>
      <Header />
      <main
        className="flex-1"
        style={{ maxWidth: "48rem", margin: "0 auto", padding: "3rem 1rem", width: "100%" }}
      >
        <h1
          className="text-3xl font-bold mb-2"
          style={{ fontFamily: "var(--font-syne)" }}
        >
          משלוחים והחזרות
        </h1>
        <p className="mb-10" style={{ color: "#6B6B6B" }}>
          מידע על תהליך ההזמנה
        </p>

        <div className="space-y-12">
          <section id="shipping" className="space-y-3">
            <h2
              className="text-xl font-bold"
              style={{ fontFamily: "var(--font-syne)" }}
            >
              מדיניות משלוחים
            </h2>
            <ul className="space-y-2 list-disc pr-5 text-base leading-relaxed">
              <li>המשלוחים נשלחים דרך YDM.</li>
              <li>משלוח עד הבית — ₪35. זמן הגעה עד 5-7 ימי עסקים מרגע ההזמנה.</li>
              <li>בתקופות עומס ייתכנו עיכובים קלים.</li>
            </ul>
            <p className="text-sm" style={{ color: "#6B6B6B" }}>
              *יום עסקים — עד השעה 15:00 בכל יום חול. שישי, שבת וחגים אינם ימי
              עסקים.
            </p>
          </section>

          <section className="space-y-3">
            <h2
              className="text-xl font-bold"
              style={{ fontFamily: "var(--font-syne)" }}
            >
              איסוף עצמי
            </h2>
            <p className="text-base leading-relaxed">
              ניתן לאסוף הזמנות מפתח תקווה בתיאום מראש דרך וואטסאפ.
            </p>
            <p className="text-base leading-relaxed">
              כאשר ההזמנה תהיה מוכנה לאיסוף, תישלח אליכם הודעה לתיאום.
            </p>
          </section>

          <section id="returns" className="space-y-3">
            <h2
              className="text-xl font-bold"
              style={{ fontFamily: "var(--font-syne)" }}
            >
              החלפות והחזרות
            </h2>
            <p className="text-base leading-relaxed">
              ניתן להחליף או להחזיר פריט שנמצא באותו המצב שבו הוא התקבל.
            </p>
            <p className="text-base leading-relaxed">
              על הפריט לחזור אלינו עד 14 ימי עסקים מהרגע שבו קיבלתם/ן אותו.
            </p>

            <h3 className="font-semibold pt-2">החזרת הפריט/ים:</h3>
            <ul className="space-y-2 list-disc pr-5 text-base leading-relaxed">
              <li>
                ניתן להחזיר את הפריט/ים בפתח תקווה בתיאום מראש דרך וואטסאפ.
              </li>
              <li>
                החזרה באמצעות דואר רשום (צרו קשר לפרטי כתובת להחזרה).
              </li>
              <li>
                החזרה באמצעות שליח מביתכם בעלות של ₪50 שינוכו מסכום הזיכוי (צרו
                קשר דרך וואטסאפ). על מנת לבצע החזרה באמצעות שליח יש ליצור איתנו
                קשר עד 7 ימי עסקים מהרגע שבו קיבלתם/ן את המשלוח.
              </li>
            </ul>

            <ul
              className="space-y-2 list-disc pr-5 text-sm pt-2"
              style={{ color: "#6B6B6B" }}
            >
              <li>אין החזר על עלויות משלוח.</li>
              <li>מומלץ לשמור את האריזה המקורית בשביל ההחזרה.</li>
              <li>לשאלות ומידע נוסף צרו קשר דרך וואטסאפ.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2
              className="text-xl font-bold"
              style={{ fontFamily: "var(--font-syne)" }}
            >
              ביטול עסקה
            </h2>
            <p className="text-base leading-relaxed">
              זיכוי בגין ביטול עסקה לפני שליחת החבילה יבוצע בניכוי דמי ביטול על
              סך 5%.
            </p>
          </section>

          <section className="space-y-3">
            <h2
              className="text-xl font-bold"
              style={{ fontFamily: "var(--font-syne)" }}
            >
              אפשרויות תשלום
            </h2>
            <p className="text-base leading-relaxed">
              כרטיס אשראי או כרטיס דביט.
            </p>
          </section>
        </div>

        <div
          className="mt-12 text-center p-8 rounded-2xl"
          style={{ backgroundColor: "#FAFAFA" }}
        >
          <p className="font-semibold mb-2">שאלות נוספות?</p>
          <p className="text-sm mb-4" style={{ color: "#6B6B6B" }}>
            אנחנו זמינים בוואטסאפ
          </p>
          <a
            href="https://wa.me/972500000000"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block px-6 py-3 text-sm font-semibold rounded-lg"
            style={{ backgroundColor: "#25D366", color: "#000000" }}
          >
            WhatsApp
          </a>
        </div>
      </main>
      <Footer />
    </>
  );
}
