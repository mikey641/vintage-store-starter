"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

// Persisted in localStorage so the choice survives across sessions.
// Null means the user hasn't decided yet — both the banner and GA
// treat that as "don't track".
const STORAGE_KEY = "ga-consent";
const EVENT_NAME = "ga-consent-changed";

type Consent = "accepted" | "declined" | null;

function readConsent(): Consent {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === "accepted" || v === "declined" ? v : null;
  } catch {
    return null;
  }
}

// Hook shared with GoogleAnalytics so it can re-render the moment the
// user clicks אישור, without requiring a page refresh.
export function useGaConsent(): Consent {
  const [state, setState] = useState<Consent>(null);

  useEffect(() => {
    setState(readConsent());
    const handler = () => setState(readConsent());
    window.addEventListener(EVENT_NAME, handler);
    return () => window.removeEventListener(EVENT_NAME, handler);
  }, []);

  return state;
}

export default function CookieConsent() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (readConsent() === null) setVisible(true);
  }, []);

  if (pathname?.startsWith("/admin")) return null;

  function decide(value: "accepted" | "declined") {
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // Private-mode Safari throws on setItem — banner will reappear
      // next visit, which is an acceptable fallback.
    }
    window.dispatchEvent(new Event(EVENT_NAME));
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-live="polite"
      dir="rtl"
      className="fixed bottom-4 left-1/2 right-auto z-50 flex w-auto max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-col items-stretch gap-2 rounded-lg border border-black bg-white px-4 py-2 shadow-lg sm:flex-row sm:items-center sm:gap-3 sm:whitespace-nowrap"
    >
      <p className="whitespace-nowrap text-xs leading-relaxed text-black sm:hidden">
        אנו משתמשים בעוגיות ·{" "}
        <a href="/privacy" className="underline">
          מדיניות פרטיות
        </a>
      </p>
      <p className="hidden text-sm leading-relaxed text-black sm:block">
        אנו משתמשים בעוגיות לצורך ניתוח נתוני גלישה. לפרטים נוספים ראו את{" "}
        <a href="/privacy" className="underline">
          מדיניות הפרטיות שלנו
        </a>
        .
      </p>
      <div className="flex gap-2 sm:contents">
        <button
          type="button"
          onClick={() => decide("accepted")}
          className="flex-1 shrink-0 rounded bg-black px-3 py-2 text-xs font-medium text-white hover:opacity-90 sm:flex-none sm:px-4 sm:text-sm"
        >
          אישור
        </button>
        <button
          type="button"
          onClick={() => decide("declined")}
          className="flex-1 shrink-0 rounded border border-black px-3 py-2 text-xs font-medium text-black hover:bg-black hover:text-white sm:flex-none sm:px-4 sm:text-sm"
        >
          דחייה
        </button>
      </div>
    </div>
  );
}
