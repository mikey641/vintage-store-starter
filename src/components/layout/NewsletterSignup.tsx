"use client";

import { useState } from "react";
import { trackNewsletterSignup } from "@/lib/analytics";

type Status = "idle" | "submitting" | "ok" | "error";

// Homepage newsletter form. Server returns a neutral "ok" whether the
// email is new or already subscribed, so we always show the same
// success state — no membership leak.
export default function NewsletterSignup() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (status === "submitting") return;
    setStatus("submitting");
    setMessage("");

    try {
      const res = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, source: "home" }),
      });
      if (!res.ok) {
        const { error } = (await res.json().catch(() => ({ error: null }))) as {
          error?: string;
        };
        setStatus("error");
        setMessage(error || "שגיאה, נסו שוב מאוחר יותר");
        return;
      }
      setStatus("ok");
      setMessage("תודה! נעדכן אתכם בקולקציות חדשות.");
      setEmail("");
      // The server returns neutral ok for both new and repeat signups,
      // so this event will occasionally fire for someone re-submitting
      // the form — that's acceptable noise given we'd rather overcount
      // than silently miss a real signup.
      trackNewsletterSignup("home");
    } catch {
      setStatus("error");
      setMessage("שגיאה, נסו שוב מאוחר יותר");
    }
  }

  if (status === "ok") {
    return (
      <p className="text-sm" style={{ color: "#000000" }}>
        {message}
      </p>
    );
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <label htmlFor="newsletter-email" className="sr-only">
          כתובת האימייל שלכם
        </label>
        <input
          id="newsletter-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="כתובת האימייל שלכם"
          className="flex-1 px-4 py-3 text-sm border"
          style={{
            backgroundColor: "#FFFFFF",
            color: "#000000",
            borderColor: "#ECECEC",
          }}
        />
        <button
          type="submit"
          disabled={status === "submitting"}
          className="px-6 py-3 text-xs uppercase tracking-wider font-semibold transition-opacity hover:opacity-80 disabled:opacity-60"
          style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
        >
          {status === "submitting" ? "רגע..." : "הרשמה"}
        </button>
      </form>
      {status === "error" && (
        <p className="mt-3 text-sm" style={{ color: "#B00000" }}>
          {message}
        </p>
      )}
    </>
  );
}
