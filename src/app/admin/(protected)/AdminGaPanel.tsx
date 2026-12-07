import { getGaSummary, type GaKeyDiagnostics } from "@/lib/gaReports";
import { formatPrice } from "@/lib/utils";

const EVENT_LABELS: Record<string, string> = {
  page_view: "צפייה בדף",
  session_start: "התחלת ביקור",
  first_visit: "ביקור ראשון",
  view_item: "צפייה במוצר",
  view_item_list: "צפייה ברשימה",
  view_cart: "צפייה בסל",
  add_to_cart: "הוספה לסל",
  remove_from_cart: "הסרה מהסל",
  begin_checkout: "התחלת תשלום",
  add_shipping_info: "פרטי משלוח",
  add_payment_info: "פרטי תשלום",
  purchase: "רכישה",
  newsletter_signup: "הרשמה לניוזלטר",
  click: "קליק",
  scroll: "גלילה",
  user_engagement: "עניין",
};

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-5 rounded-xl" style={{ backgroundColor: "#FAFAFA" }}>
      <p className="text-xs mb-1" style={{ color: "#6B6B6B" }}>
        {label}
      </p>
      <p
        className="text-2xl font-bold"
        style={{ fontFamily: "var(--font-syne)", color: "#000000" }}
      >
        {value}
      </p>
    </div>
  );
}

function SetupInstructions({
  have,
}: {
  have?: { propertyId: boolean; clientEmail: boolean; privateKey: boolean };
}) {
  return (
    <div
      className="p-6 rounded-xl space-y-3 text-sm"
      style={{ backgroundColor: "#FAFAFA", color: "#333333" }}
    >
      <h3 className="font-semibold text-base">GA4 Dashboard — הגדרה</h3>
      <p style={{ color: "#6B6B6B" }}>
        כדי להציג נתונים, יש להגדיר חשבון שירות ב‑Google Cloud ולחבר אותו
        לנכס GA4 שלכם. הוסיפו את המשתנים הבאים ל‑.env.local:
      </p>
      <pre
        className="p-3 rounded-lg text-xs overflow-x-auto"
        dir="ltr"
        style={{ backgroundColor: "#FFFFFF", border: "1px solid #ECECEC" }}
      >
        {`GA4_PROPERTY_ID=123456789
GA_SERVICE_ACCOUNT_CLIENT_EMAIL=ga-reader@project.iam.gserviceaccount.com
GA_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\n...\\n-----END PRIVATE KEY-----\\n"`}
      </pre>
      {have ? (
        <ul className="text-xs space-y-1" dir="ltr">
          <li>GA4_PROPERTY_ID: {have.propertyId ? "✓ set" : "✗ missing"}</li>
          <li>
            GA_SERVICE_ACCOUNT_CLIENT_EMAIL:{" "}
            {have.clientEmail ? "✓ set" : "✗ missing"}
          </li>
          <li>
            GA_SERVICE_ACCOUNT_PRIVATE_KEY:{" "}
            {have.privateKey ? "✓ set" : "✗ missing"}
          </li>
        </ul>
      ) : null}
      <ol className="list-decimal space-y-1 pr-5" style={{ color: "#333333" }}>
        <li>ב‑Google Cloud: הפעילו את Google Analytics Data API</li>
        <li>צרו Service Account, הורידו מפתח JSON</li>
        <li>
          ב‑GA4 Admin → Property Access → הוסיפו את כתובת המייל של
          ה‑Service Account עם הרשאת Viewer
        </li>
        <li>
          את <code>GA4_PROPERTY_ID</code> מוצאים ב‑GA4 Admin → Property
          Details (מספר בלבד, בלי "properties/")
        </li>
      </ol>
    </div>
  );
}

function ErrorBox({
  message,
  diagnostics,
}: {
  message: string;
  diagnostics?: GaKeyDiagnostics;
}) {
  return (
    <div
      className="p-6 rounded-xl space-y-3 text-sm"
      style={{ backgroundColor: "#FFF5F5", color: "#333333", border: "1px solid #F5D0D0" }}
    >
      <h3 className="font-semibold text-base" style={{ color: "#B00000" }}>
        GA4 API — שגיאה
      </h3>
      <p style={{ color: "#6B6B6B" }}>
        משתני הסביבה מוגדרים, אבל הקריאה ל‑Google Analytics Data API נכשלה.
      </p>
      <pre
        className="p-3 rounded-lg text-xs overflow-x-auto whitespace-pre-wrap break-all"
        dir="ltr"
        style={{ backgroundColor: "#FFFFFF", border: "1px solid #ECECEC" }}
      >
        {message}
      </pre>
      {diagnostics ? (
        <div className="text-xs space-y-1" dir="ltr">
          <p className="font-semibold">Private key diagnostics (after normalize):</p>
          <ul className="space-y-0.5">
            <li>length: {diagnostics.length}</li>
            <li>
              starts with &quot;-----BEGIN&quot;:{" "}
              {diagnostics.startsWithPemHeader ? "✓" : "✗"}
            </li>
            <li>
              ends with &quot;-----&quot;:{" "}
              {diagnostics.endsWithPemFooter ? "✓" : "✗"}
            </li>
            <li>
              has real newlines: {diagnostics.hasRealNewlines ? "✓" : "✗"}
            </li>
            <li>
              raw has literal \n sequences:{" "}
              {diagnostics.hasLiteralBackslashN ? "✓" : "✗"}
            </li>
            <li>
              raw has literal \\n (double-escaped):{" "}
              {diagnostics.hasLiteralDoubleBackslashN ? "✓" : "✗"}
            </li>
            <li>first line: <code>{diagnostics.firstLine}</code></li>
            <li>last line: <code>{diagnostics.lastLine}</code></li>
          </ul>
        </div>
      ) : null}
      <p className="text-xs" style={{ color: "#6B6B6B" }}>
        Common causes: ה‑Service Account לא קיבל הרשאת Viewer לנכס ב‑GA4;
        ה‑Google Analytics Data API לא מופעל בפרויקט ה‑GCP; פורמט המפתח
        הפרטי שבור (למשל סוגרי מרכאות נכנסו לערך); או GA4_PROPERTY_ID שגוי.
      </p>
    </div>
  );
}

export default async function AdminGaPanel() {
  const result = await getGaSummary(28);

  if (result.kind === "missing") {
    return (
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-semibold">Google Analytics — 28 ימים אחרונים</h2>
        </div>
        <SetupInstructions have={result.have} />
      </section>
    );
  }

  if (result.kind === "error") {
    return (
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-semibold">Google Analytics — 28 ימים אחרונים</h2>
        </div>
        <ErrorBox message={result.message} diagnostics={result.diagnostics} />
      </section>
    );
  }

  const { summary } = result;
  const { totals, topPages, topEvents, ecommerce } = summary;

  return (
    <section className="space-y-6">
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">Google Analytics — 28 ימים אחרונים</h2>
        <span className="text-xs" style={{ color: "#6B6B6B" }} dir="ltr">
          {summary.range.from} → {summary.range.to}
        </span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          label="משתמשים פעילים"
          value={totals.activeUsers.toLocaleString("he-IL")}
        />
        <StatCard
          label="ביקורים"
          value={totals.sessions.toLocaleString("he-IL")}
        />
        <StatCard
          label="צפיות בדפים"
          value={totals.screenPageViews.toLocaleString("he-IL")}
        />
        <StatCard
          label="המרות"
          value={totals.conversions.toLocaleString("he-IL")}
        />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <StatCard
          label="הוספות לסל"
          value={ecommerce.addToCart.toLocaleString("he-IL")}
        />
        <StatCard
          label="התחלות תשלום"
          value={ecommerce.beginCheckout.toLocaleString("he-IL")}
        />
        <StatCard
          label="רכישות"
          value={ecommerce.purchase.toLocaleString("he-IL")}
        />
        <StatCard
          label="הכנסות GA"
          value={formatPrice(Math.round(ecommerce.revenue * 100))}
        />
        <StatCard
          label="הרשמות לניוזלטר"
          value={ecommerce.newsletterSignups.toLocaleString("he-IL")}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <h3 className="font-semibold text-sm mb-3">דפים מובילים</h3>
          <div className="rounded-xl overflow-hidden" style={{ backgroundColor: "#FAFAFA" }}>
            {topPages.length === 0 ? (
              <p className="p-4 text-sm" style={{ color: "#6B6B6B" }}>
                אין נתונים
              </p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {topPages.map((p) => (
                    <tr
                      key={p.path}
                      className="border-b last:border-0"
                      style={{ borderColor: "#ECECEC" }}
                    >
                      <td
                        className="p-3 truncate max-w-0"
                        style={{ color: "#333333" }}
                        dir="ltr"
                      >
                        {p.path}
                      </td>
                      <td
                        className="p-3 text-left font-mono"
                        style={{ color: "#000000" }}
                      >
                        {p.views.toLocaleString("he-IL")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div>
          <h3 className="font-semibold text-sm mb-3">אירועים מובילים</h3>
          <div className="rounded-xl overflow-hidden" style={{ backgroundColor: "#FAFAFA" }}>
            {topEvents.length === 0 ? (
              <p className="p-4 text-sm" style={{ color: "#6B6B6B" }}>
                אין נתונים
              </p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {topEvents.map((e) => (
                    <tr
                      key={e.name}
                      className="border-b last:border-0"
                      style={{ borderColor: "#ECECEC" }}
                    >
                      <td className="p-3" style={{ color: "#333333" }}>
                        {EVENT_LABELS[e.name] ?? e.name}
                      </td>
                      <td
                        className="p-3 text-left font-mono"
                        style={{ color: "#000000" }}
                      >
                        {e.count.toLocaleString("he-IL")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
