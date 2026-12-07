"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export default function SearchBar() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when panel opens
  useEffect(() => {
    if (open) inputRef.current?.focus();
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

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = value.trim();
    if (!q) return;
    router.push(`/?q=${encodeURIComponent(q)}`);
    setOpen(false);
    setValue("");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="חיפוש"
        className="p-1 transition-opacity hover:opacity-60"
        style={{
          background: "transparent",
          border: "none",
          outline: "none",
          cursor: "pointer",
          color: "#000000",
          WebkitTapHighlightColor: "transparent",
        }}
      >
        <SearchIcon />
      </button>

      {open && (
        <div
          onClick={() => setOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 90,
            backgroundColor: "rgba(0,0,0,0.35)",
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="חיפוש"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              backgroundColor: "#FFFFFF",
              borderBottom: "1px solid #ECECEC",
              padding: "1.5rem",
            }}
          >
            <form
              onSubmit={handleSubmit}
              style={{
                maxWidth: "40rem",
                margin: "0 auto",
                display: "flex",
                alignItems: "center",
                gap: "1rem",
                borderBottom: "1px solid #000000",
                paddingBottom: "0.5rem",
              }}
            >
              <SearchIcon />
              <input
                ref={inputRef}
                type="text"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="חפשו פריט..."
                aria-label="חיפוש פריט"
                style={{
                  flex: 1,
                  border: "none",
                  outline: "none",
                  background: "transparent",
                  fontSize: "1.125rem",
                  color: "#000000",
                  padding: "0.5rem 0",
                  WebkitTapHighlightColor: "transparent",
                  boxShadow: "none",
                }}
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="סגור"
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "#666666",
                  padding: "0.25rem",
                  lineHeight: 1,
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

function SearchIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}>
      <circle cx="11" cy="11" r="7" />
      <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
    </svg>
  );
}
