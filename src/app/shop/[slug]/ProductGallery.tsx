"use client";

import { useState } from "react";
import Image from "next/image";

interface Props {
  images: string[];
  alt: string;
}

/**
 * Product detail gallery — Pull&Bear-style layout.
 *
 * Desktop (md+): a narrow column of small thumbnails on the start side,
 *   main image fills the rest of the row.
 * Mobile: main image on top, thumbnails as a horizontally-scrollable
 *   strip below it. Single-image products skip the thumbnail rail
 *   entirely.
 */
export default function ProductGallery({ images, alt }: Props) {
  const [index, setIndex] = useState(0);
  const safe = images.length > 0 ? images : ["/placeholder-product.jpg"];
  const active = safe[Math.min(index, safe.length - 1)];
  const hasMultiple = safe.length > 1;

  return (
    <div className="flex flex-col-reverse gap-3 md:flex-row md:items-start">
      {hasMultiple && (
        <div
          className="
            flex shrink-0 gap-2 overflow-x-auto
            md:flex-col md:overflow-x-visible
          "
          style={{ scrollbarWidth: "thin" }}
        >
          {safe.map((img, i) => {
            const isActive = i === index;
            return (
              <button
                type="button"
                key={i}
                onClick={() => setIndex(i)}
                aria-label={`${alt} ${i + 1}`}
                aria-current={isActive ? "true" : undefined}
                className="relative aspect-[3/4] w-16 shrink-0 overflow-hidden bg-[#F5F5F5] transition-opacity"
                style={{
                  outline: isActive ? "1px solid #000" : "1px solid transparent",
                  outlineOffset: "-1px",
                  opacity: isActive ? 1 : 0.65,
                  cursor: "pointer",
                }}
              >
                <Image src={img} alt="" fill className="object-cover object-top" sizes="64px" />
              </button>
            );
          })}
        </div>
      )}
      <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#F5F5F5] md:min-w-0 md:flex-1">
        <Image
          src={active}
          alt={alt}
          fill
          className="object-cover object-top"
          priority
          sizes="(max-width: 768px) 100vw, 600px"
        />
      </div>
    </div>
  );
}
