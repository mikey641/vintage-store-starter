"use client";

import { useEffect, useState } from "react";

export default function FiltersPanel({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  // Lock body scroll while the mobile modal is open
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {/* Desktop sidebar — hidden on mobile */}
      <aside className="max-md:hidden md:w-48 md:flex-shrink-0">
        {children}
      </aside>

      {/* Mobile filter button — inline at top of column, sticky while scrolling */}
      <div
        className="md:hidden"
        style={{ position: "sticky", top: "5.5rem", zIndex: 40 }}
      >
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="פתח סינון"
          className="flex items-center justify-between w-full py-3 px-4 text-xs uppercase tracking-[0.15em] font-semibold"
          style={{
            border: "1px solid #000000",
            backgroundColor: "#FFFFFF",
            color: "#000000",
            cursor: "pointer",
            boxShadow: "0 2px 8px rgba(0,0,0,0.06)",
          }}
        >
          <span>סינון</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 4.5h18M6 12h12M10 19.5h4" />
          </svg>
        </button>
      </div>

      {/* Mobile modal */}
      {open && (
        <div
          className="md:hidden"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 90,
            backgroundColor: "rgba(0,0,0,0.5)",
          }}
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="סינון"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "absolute",
              insetInlineStart: 0,
              top: 0,
              bottom: 0,
              width: "88%",
              maxWidth: "22rem",
              backgroundColor: "#FFFFFF",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
            }}
          >
            {/* Modal header */}
            <div
              className="flex items-center justify-between px-5 py-4 border-b"
              style={{ borderColor: "#ECECEC", position: "sticky", top: 0, backgroundColor: "#FFFFFF", zIndex: 1 }}
            >
              <span
                className="text-sm uppercase font-semibold"
                style={{ letterSpacing: "0.15em", color: "#000000" }}
              >
                סינון
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="סגור"
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "#000000",
                  padding: "0.25rem",
                  lineHeight: 1,
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Modal body */}
            <div className="p-5" style={{ flex: 1 }}>
              {children}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
