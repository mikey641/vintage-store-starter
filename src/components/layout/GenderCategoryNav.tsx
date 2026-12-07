"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CATEGORIES_BY_GENDER, SUBCATEGORIES, type GenderKey } from "@/lib/utils";

interface Props {
  hiddenCategories?: string[];
  hiddenSubcategories?: string[];
}

export default function GenderCategoryNav({
  hiddenCategories = [],
  hiddenSubcategories = [],
}: Props) {
  const hiddenCatSet = new Set(hiddenCategories);
  const hiddenSubSet = new Set(hiddenSubcategories);
  // Mobile tap-to-open for the gender dropdowns (desktop hover is CSS-only).
  const [tapOpen, setTapOpen] = useState<GenderKey | null>(null);
  // Which category inside an open gender menu has its subcategories expanded.
  const [expanded, setExpanded] = useState<{ gender: GenderKey; cat: string } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!tapOpen && !expanded) return;
    function handleOutside(e: MouseEvent | TouchEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setTapOpen(null);
        setExpanded(null);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [tapOpen, expanded]);

  function toggleGender(gender: GenderKey) {
    setTapOpen(tapOpen === gender ? null : gender);
    setExpanded(null);
  }

  function setSubOpen(gender: GenderKey, cat: string, open: boolean) {
    if (open) {
      setExpanded({ gender, cat });
    } else if (expanded?.gender === gender && expanded.cat === cat) {
      setExpanded(null);
    }
  }

  return (
    <div
      ref={containerRef}
      className="flex items-center justify-center gap-16 md:gap-24"
    >
      <GenderItem
        gender="women"
        label="נשים"
        tapOpen={tapOpen === "women"}
        expandedCat={expanded?.gender === "women" ? expanded.cat : null}
        onToggle={() => toggleGender("women")}
        onSetSub={(cat, open) => setSubOpen("women", cat, open)}
        hiddenCatSet={hiddenCatSet}
        hiddenSubSet={hiddenSubSet}
      />
      <GenderItem
        gender="men"
        label="גברים"
        tapOpen={tapOpen === "men"}
        expandedCat={expanded?.gender === "men" ? expanded.cat : null}
        onToggle={() => toggleGender("men")}
        onSetSub={(cat, open) => setSubOpen("men", cat, open)}
        hiddenCatSet={hiddenCatSet}
        hiddenSubSet={hiddenSubSet}
      />
    </div>
  );
}

function GenderItem({
  gender,
  label,
  tapOpen,
  expandedCat,
  onToggle,
  onSetSub,
  hiddenCatSet,
  hiddenSubSet,
}: {
  gender: GenderKey;
  label: string;
  tapOpen: boolean;
  expandedCat: string | null;
  onToggle: () => void;
  onSetSub: (cat: string, open: boolean) => void;
  hiddenCatSet: Set<string>;
  hiddenSubSet: Set<string>;
}) {
  const categories = CATEGORIES_BY_GENDER[gender].filter(
    (c) => !hiddenCatSet.has(c.value)
  );

  return (
    <div
      className="group relative"
      style={{ padding: "0.75rem 1.25rem" }}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={tapOpen}
        aria-controls={`gender-menu-${gender}`}
        className="group/btn flex items-center gap-1.5 text-lg md:text-xl uppercase tracking-[0.15em] font-semibold transition-colors"
        style={{
          color: "#000000",
          background: "transparent",
          border: "none",
          cursor: "pointer",
          padding: 0,
        }}
      >
        <span className="border-b border-transparent group-hover/btn:border-black transition-colors pb-0.5">
          {label}
        </span>
        <Chevron open={tapOpen} />
      </button>

      <div
        id={`gender-menu-${gender}`}
        className={`${tapOpen ? "block" : "hidden"} group-hover:block`}
        style={{
          position: "absolute",
          top: "100%",
          left: "50%",
          transform: "translateX(-50%)",
          minWidth: "15rem",
          backgroundColor: "#FFFFFF",
          border: "1px solid #ECECEC",
          boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
          zIndex: 100,
        }}
      >
        <ul className="py-2">
          <li>
            <Link
              href={`/?gender=${gender}`}
              scroll={false}
              className="block px-5 py-3 text-sm uppercase tracking-[0.12em] text-center transition-colors hover:bg-[#FAFAFA] border-b"
              style={{ color: "#000000", borderColor: "#ECECEC" }}
            >
              הכל
            </Link>
          </li>
          {categories.map((cat) => {
            const subs = (SUBCATEGORIES[gender][cat.value] ?? []).filter(
              (s) => !hiddenSubSet.has(s.value)
            );
            const isOpen = expandedCat === cat.value;
            return (
              <li key={cat.value}>
                <div
                  className="flex items-stretch"
                  style={{ borderBottom: "1px solid #F5F5F5" }}
                >
                  <Link
                    href={`/?gender=${gender}&category=${cat.value}`}
                    scroll={false}
                    className="flex-1 px-5 py-3 text-sm uppercase tracking-[0.12em] text-center transition-colors hover:bg-[#FAFAFA]"
                    style={{ color: "#000000" }}
                  >
                    {cat.label}
                  </Link>
                  {subs.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onSetSub(cat.value, !isOpen);
                      }}
                      aria-label={`הצג תת-קטגוריות של ${cat.label}`}
                      aria-expanded={isOpen}
                      className="px-3 transition-colors hover:bg-[#FAFAFA]"
                      style={{
                        background: "transparent",
                        border: "none",
                        borderInlineStart: "1px solid #F5F5F5",
                        cursor: "pointer",
                        color: "#000000",
                      }}
                    >
                      <Chevron open={isOpen} />
                    </button>
                  )}
                </div>
                {isOpen && subs.length > 0 && (
                  <ul style={{ backgroundColor: "#FAFAFA" }}>
                    {subs.map((sub) => (
                      <li key={sub.value}>
                        <Link
                          href={`/?gender=${gender}&category=${cat.value}&subcategory=${sub.value}`}
                          scroll={false}
                          className="block px-8 py-2.5 text-xs tracking-[0.1em] text-center transition-colors hover:bg-[#F0F0F0]"
                          style={{ color: "#333333" }}
                        >
                          {sub.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      aria-hidden="true"
      className="transition-transform group-hover/btn:rotate-180"
      style={{ transform: open ? "rotate(180deg)" : undefined }}
    >
      <path
        d="M2 3.5L5 6.5L8 3.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
