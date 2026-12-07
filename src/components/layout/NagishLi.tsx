"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";

// NagishLi v3.0 beta accessibility widget. Loads on every customer-facing
// page so the widget renders its own native trigger icon (no pre-load gate).
export default function NagishLi() {
  const pathname = usePathname();

  // Staff-only admin doesn't need a customer a11y widget, and hiding it
  // here prevents admin URLs (e.g. /admin/orders/<uuid>) from leaking via
  // Referer when a staff user clicks any of the widget's outbound links.
  if (pathname?.startsWith("/admin")) return null;

  return (
    <>
      <Script
        id="nagishli-config"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: 'var nagishli_config = { language: "he", color: "black" };',
        }}
      />
      {/* Serve jQuery 3.7.1 locally so NagishLi's fallback CDN fetch
          (jQuery 1.8.0 from code.jquery.com, 2012-era, multiple XSS CVEs)
          never fires — window.jQuery is already defined when NagishLi boots. */}
      <Script src="/jquery-3.7.1.min.js" strategy="afterInteractive" />
      <Script src="/nagishli_beta.js" strategy="afterInteractive" />
      {/* The v3 beta is heavily obfuscated and paints its trigger icon via
          inline markup we can't predict from CSS alone. So in addition to
          positioning rules we run a MutationObserver that swaps the
          trigger's children for the Material accessibility figure SVG
          whenever the widget re-renders it. */}
      <Script
        id="nagishli-icon-swap"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
            (function () {
              var SVG = '<svg data-vs-icon="1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#FFFFFF" style="width:44px;height:44px;position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);pointer-events:none;"><path d="M20.5 6c-2.61.7-5.67 1-8.5 1s-5.89-.3-8.5-1L3 8c1.86.5 4 .83 6 1v13h2v-6h2v6h2V9c2-.17 4.14-.5 6-1l-.5-2zM12 6c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z"/></svg>';
              function paint(trigger) {
                if (!trigger) return;
                if (trigger.querySelector('svg[data-vs-icon="1"]')) return;
                // Hide the widget's native wheelchair markup but keep the
                // containers so they don't collapse the trigger's layout.
                trigger.querySelectorAll('img, i').forEach(function (el) {
                  el.style.display = 'none';
                });
                trigger.querySelectorAll('.nagishli-trigger-icon, span').forEach(function (el) {
                  el.style.backgroundImage = 'none';
                  el.style.color = 'transparent';
                  el.style.fontSize = '0';
                });
                trigger.insertAdjacentHTML('beforeend', SVG);
              }
              function scan() {
                document.querySelectorAll('#NagishLiTrigger').forEach(paint);
              }
              // Initial attempts — the widget boots after jQuery ready so
              // the trigger may not exist yet on first tick.
              scan();
              var tries = 0;
              var interval = setInterval(function () {
                scan();
                if (++tries > 40) clearInterval(interval);
              }, 250);
              // Long-term watcher — the widget re-renders the icon when
              // the panel opens/closes, which would wipe our SVG.
              var mo = new MutationObserver(function () { scan(); });
              mo.observe(document.body, { childList: true, subtree: true });
            })();
          `,
        }}
      />
      {/* Pin the trigger above the WhatsApp button on the left. */}
      <style>{`
        #NagishLiTrigger {
          bottom: 3.75rem !important;
          left: 1.5rem !important;
          right: auto !important;
          top: auto !important;
          width: 1.625rem !important;
          height: 1.625rem !important;
          position: fixed !important;
          overflow: visible !important;
          border-radius: 9999px !important;
        }
        @media (min-width: 768px) {
          #NagishLiTrigger {
            bottom: 5.5rem !important;
            width: 3.25rem !important;
            height: 3.25rem !important;
          }
        }
        #NagishLiTrigger,
        #NagishLiTrigger * {
          border-radius: 9999px !important;
        }
        #NagishLiTrigger .nagishli-trigger-icon {
          background-image: none !important;
          position: relative !important;
          width: 100% !important;
          height: 100% !important;
        }
        #NagishLiTrigger .nagishli-trigger-icon::before,
        #NagishLiTrigger .nagishli-trigger-icon::after {
          content: none !important;
          display: none !important;
        }
        #NagishLiTrigger svg[data-vs-icon="1"] {
          width: 0.875rem !important;
          height: 0.875rem !important;
        }
        @media (min-width: 768px) {
          #NagishLiTrigger svg[data-vs-icon="1"] {
            width: 1.75rem !important;
            height: 1.75rem !important;
          }
        }
      `}</style>
    </>
  );
}
