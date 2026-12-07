"use client";

import { useState } from "react";
import { ADMIN_CSRF_FETCH_HEADERS } from "@/lib/adminCsrf";

type SendResult =
  | { kind: "idle" }
  | { kind: "sending" }
  | {
      kind: "done";
      mode: "test" | "broadcast";
      total?: number;
      sent: number;
      failed?: number;
      errors?: string[];
    }
  | { kind: "error"; message: string };

// Minimal default template. Intentionally sparse — the admin is expected
// to write their own content. Serves as a structural starting point so
// the first send-day isn't spent fighting table markup.
const DEFAULT_HTML = `<h1 style="font-size:22px;margin:0 0 16px;">כותרת הדיוור</h1>
<p style="font-size:14px;line-height:1.7;margin:0 0 16px;">
  כתבו כאן את התוכן. אפשר להשתמש ב-HTML — תגיות inline-style עובדות הכי טוב בכל תוכנות הדואר.
</p>
<p style="margin:24px 0 0;">
  <a href="https://example.com" style="display:inline-block;padding:10px 20px;background:#000;color:#fff;text-decoration:none;border-radius:8px;font-size:14px;">לצפייה בקולקציה</a>
</p>`;

export default function ComposeForm({ activeCount }: { activeCount: number }) {
  const [subject, setSubject] = useState("");
  const [html, setHtml] = useState(DEFAULT_HTML);
  const [testEmail, setTestEmail] = useState("");
  const [result, setResult] = useState<SendResult>({ kind: "idle" });

  async function send(mode: "test" | "broadcast") {
    if (!subject.trim()) {
      setResult({ kind: "error", message: "חובה להזין נושא" });
      return;
    }
    if (!html.trim()) {
      setResult({ kind: "error", message: "חובה להזין תוכן HTML" });
      return;
    }
    if (mode === "test" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
      setResult({ kind: "error", message: "כתובת אימייל לבדיקה לא תקינה" });
      return;
    }
    // The broadcast confirm is intentionally blocking — once an email is
    // out, it's out. Don't replace this with a pretty modal that's
    // easier to dismiss accidentally.
    if (mode === "broadcast") {
      const ok = window.confirm(
        `לשלוח ל-${activeCount} נמענים פעילים? פעולה זו אינה הפיכה.`,
      );
      if (!ok) return;
    }

    setResult({ kind: "sending" });
    try {
      const res = await fetch("/api/admin/newsletter/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...ADMIN_CSRF_FETCH_HEADERS,
        },
        body: JSON.stringify({
          mode,
          subject: subject.trim(),
          html,
          ...(mode === "test" ? { testEmail: testEmail.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResult({ kind: "error", message: data?.error ?? "שגיאת שליחה" });
        return;
      }
      setResult({
        kind: "done",
        mode: data.mode,
        total: data.total,
        sent: data.sent ?? 0,
        failed: data.failed,
        errors: data.errors,
      });
    } catch (e) {
      setResult({
        kind: "error",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  const busy = result.kind === "sending";

  return (
    <div className="space-y-5">
      <div>
        <label
          className="block text-sm font-semibold mb-2"
          htmlFor="subject"
        >
          נושא
        </label>
        <input
          id="subject"
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={200}
          disabled={busy}
          className="w-full px-3 py-2 border rounded-lg text-sm"
          style={{ borderColor: "#ECECEC" }}
          placeholder="למשל: קולקציית קיץ חדשה עלתה לאתר"
        />
      </div>

      <div>
        <label className="block text-sm font-semibold mb-2" htmlFor="html">
          תוכן (HTML)
        </label>
        <p className="text-xs mb-2" style={{ color: "#6B6B6B" }}>
          השתמשו ב-inline styles. פוטר הסרה מרשימת התפוצה מתווסף אוטומטית.
        </p>
        <textarea
          id="html"
          value={html}
          onChange={(e) => setHtml(e.target.value)}
          rows={14}
          disabled={busy}
          dir="ltr"
          className="w-full px-3 py-2 border rounded-lg font-mono text-xs"
          style={{ borderColor: "#ECECEC" }}
        />
      </div>

      <div
        className="rounded-lg border p-4 space-y-3"
        style={{ borderColor: "#ECECEC", backgroundColor: "#FAFAFA" }}
      >
        <h2 className="text-sm font-semibold">שליחת בדיקה</h2>
        <p className="text-xs" style={{ color: "#6B6B6B" }}>
          מומלץ תמיד לשלוח לעצמכם קודם ולבדוק איך זה נראה בתיבת הדואר.
        </p>
        <div className="flex gap-2">
          <input
            type="email"
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            placeholder="your@email.com"
            disabled={busy}
            dir="ltr"
            className="flex-1 px-3 py-2 border rounded-lg text-sm"
            style={{ borderColor: "#ECECEC" }}
          />
          <button
            type="button"
            onClick={() => send("test")}
            disabled={busy}
            className="px-4 py-2 text-xs font-semibold rounded-lg border transition-colors hover:bg-[#000000] hover:text-white hover:border-[#000000] disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ borderColor: "#ECECEC", cursor: "pointer" }}
          >
            שליחה לבדיקה
          </button>
        </div>
      </div>

      <div
        className="rounded-lg border p-4 space-y-3"
        style={{ borderColor: "#ECECEC" }}
      >
        <h2 className="text-sm font-semibold">שליחה לרשימה</h2>
        <p className="text-xs" style={{ color: "#6B6B6B" }}>
          יישלחו {activeCount} הודעות לנמענים הפעילים. ממתינים ונרשמים שהוסרו
          לא יקבלו.
        </p>
        <button
          type="button"
          onClick={() => send("broadcast")}
          disabled={busy || activeCount === 0}
          className="w-full px-4 py-3 text-sm font-semibold rounded-lg text-white transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
          style={{ backgroundColor: "#000000", cursor: "pointer" }}
        >
          {busy ? "שולח..." : `שליחה ל-${activeCount} נמענים`}
        </button>
      </div>

      {result.kind === "error" && (
        <div
          className="rounded-lg border p-4 text-sm"
          style={{ borderColor: "#FFCDD2", backgroundColor: "#FFEBEE", color: "#B71C1C" }}
        >
          {result.message}
        </div>
      )}

      {result.kind === "done" && (
        <div
          className="rounded-lg border p-4 text-sm space-y-2"
          style={{ borderColor: "#C8E6C9", backgroundColor: "#E8F5E9", color: "#1B5E20" }}
        >
          <p className="font-semibold">
            {result.mode === "test"
              ? "נשלחה הודעת בדיקה"
              : `הדיוור נשלח: ${result.sent} הצליחו${result.failed ? ` · ${result.failed} נכשלו` : ""}`}
          </p>
          {result.errors && result.errors.length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs">פירוט שגיאות</summary>
              <ul className="mt-2 text-xs space-y-1" dir="ltr">
                {result.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
