"use client";

import { Suspense, useEffect } from "react";
import Script from "next/script";
import { usePathname, useSearchParams } from "next/navigation";
import { trackPageView } from "@/lib/analytics";
import { useGaConsent } from "./CookieConsent";

// GA4 pageview + app-shell loader. Admin routes are excluded so staff
// activity and URLs (which contain order UUIDs) never reach Google.
// Also gated on cookie consent — nothing loads until the visitor
// clicks אישור in the banner.
export default function GoogleAnalytics() {
  const pathname = usePathname();
  const id = process.env.NEXT_PUBLIC_GA4_ID;
  const consent = useGaConsent();

  if (!id) return null;
  if (pathname?.startsWith("/admin")) return null;
  if (consent !== "accepted") return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${id}`}
        strategy="afterInteractive"
      />
      <Script
        id="ga4-init"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            window.gtag = gtag;
            gtag('js', new Date());
            gtag('config', '${id}', { send_page_view: false });
          `,
        }}
      />
      <Suspense fallback={null}>
        <PageViewTracker id={id} />
      </Suspense>
    </>
  );
}

// Client-side navigation in App Router doesn't re-run the gtag snippet, so
// we fire page_view manually on every pathname/search change.
function PageViewTracker({ id }: { id: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const qs = searchParams?.toString();
    const page_path = qs ? `${pathname}?${qs}` : pathname;
    trackPageView({
      page_path,
      page_location: window.location.href,
      page_title: document.title,
      id,
    });
  }, [pathname, searchParams, id]);

  return null;
}
