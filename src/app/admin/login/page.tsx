"use client";

import { useState } from "react";

export default function AdminLoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });

    if (res.ok) {
      // Hard navigation instead of router.push:
      //
      // 1. Password-manager / autofill extensions monkey-patch the
      //    <input type="password"> DOM. When React tried to unmount this
      //    form on a soft navigation it fought the extension over
      //    insertBefore and surfaced a NotFoundError to the user. A full
      //    page load sidesteps React reconciliation entirely.
      // 2. Auth redirects are more reliable on a hard reload anyway —
      //    the new admin_session cookie is guaranteed to be on the
      //    request for /admin, and there's no cached RSC payload from
      //    before we were authed.
      window.location.href = "/admin";
    } else {
      setError("סיסמה שגויה");
      setLoading(false);
    }
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{ backgroundColor: "#FFFFFF" }}
    >
      <div className="w-full max-w-sm p-8 rounded-2xl" style={{ backgroundColor: "#FAFAFA" }}>
        <h1
          className="text-2xl font-bold mb-2 text-center"
          style={{ fontFamily: "var(--font-syne)" }}
        >
          VINTAGE STORE
        </h1>
        <p className="text-center text-sm mb-8" style={{ color: "#6B6B6B" }}>
          כניסה לניהול
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="סיסמה"
            required
            className="w-full px-4 py-3 rounded-lg border text-sm"
            style={{ borderColor: "#ECECEC", backgroundColor: "#FFFFFF", direction: "ltr" }}
          />

          {error && <p className="text-sm text-black text-center">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 font-semibold text-sm rounded-lg transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ backgroundColor: "#000000", color: "#FFFFFF" }}
          >
            {loading ? "מכנס..." : "כניסה"}
          </button>
        </form>
      </div>
    </div>
  );
}
