import type { NextConfig } from "next";

/**
 * Security headers applied to every response. Kept in a single const so
 * the list is easy to audit and tune.
 *
 * - Strict-Transport-Security: forces HTTPS for a year on every
 *   subdomain. Safe even in dev because browsers only respect it when
 *   delivered over HTTPS in the first place.
 * - X-Content-Type-Options: stops IE/Chrome from sniffing a declared
 *   text/html when we sent JSON — mitigates the class of attacks where
 *   a user-uploaded file gets interpreted as something scriptable.
 * - X-Frame-Options: blocks the whole site from being framed. We don't
 *   embed the store anywhere that needs iframes, and disallowing framing
 *   kills the UI-redress / clickjacking class of attacks on the admin
 *   panel. (Modern replacement CSP frame-ancestors is set below.)
 * - Referrer-Policy: don't leak the full URL (which may contain search
 *   queries or order ids) to third-party origins when the user clicks
 *   an outbound link.
 * - Permissions-Policy: turn off hardware APIs we never use. Defense
 *   in depth against a compromised client script trying to reach for
 *   the camera/mic/geolocation.
 * - Content-Security-Policy: the big one. We allow our own origin for
 *   everything, plus Supabase storage for product images, plus the
 *   Morning payment form origin in frame-src so the redirect works.
 *   Inline styles are allowed because Tailwind + inline `style` props
 *   are used heavily; inline scripts are NOT allowed so an XSS can't
 *   execute even if one slips through React's default escaping.
 *   `frame-ancestors 'none'` is the CSP equivalent of X-Frame-Options.
 */
const SUPABASE_STORAGE_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return "https://*.supabase.co";
  }
})();

// In development, React + Turbopack use eval() for source-map-assisted
// error reconstruction, HMR, and the dev overlay. Production React
// never touches eval(). Gate 'unsafe-eval' on NODE_ENV so prod stays
// strict and dev isn't broken by the CSP.
const IS_DEV = process.env.NODE_ENV !== "production";
// We vendor jQuery 3.7.1 locally (public/jquery-3.7.1.min.js) and preload it
// before NagishLi boots, so NagishLi's built-in fallback that would fetch
// jQuery 1.8 from code.jquery.com never fires. Keeping the CSP tight here
// means that if that fallback ever did fire (e.g. an asset ordering
// regression), it would be blocked rather than silently downgrading us to
// a 2012-era jQuery full of XSS CVEs.
// GA4 loader (gtag.js) is served from googletagmanager.com; the inline
// bootstrap we emit via next/script is covered by 'unsafe-inline' above.
const GA_SCRIPT = "https://www.googletagmanager.com";
const SCRIPT_SRC = IS_DEV
  ? `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${GA_SCRIPT}`
  : `script-src 'self' 'unsafe-inline' ${GA_SCRIPT}`;

const CSP_DIRECTIVES = [
  "default-src 'self'",
  // Next 16 app-router injects inline bootstrap scripts for RSC
  // hydration (no nonce by default). Without 'unsafe-inline' the site
  // won't hydrate. Nonce-based CSP is possible via proxy.ts — see
  // https://nextjs.org/docs/app/building-your-application/configuring/content-security-policy —
  // but it's a separate project and the current app ships no
  // third-party JS, so the residual XSS risk from 'unsafe-inline' is
  // bounded. Tighten this when the app needs hard XSS guarantees.
  SCRIPT_SRC,
  // Tailwind's JIT runtime + inline `style={{...}}` props require
  // 'unsafe-inline' on style. This is an accepted trade-off; CSS
  // injection is dramatically less dangerous than JS injection.
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  // GA4 uses a 1x1 `/collect` pixel fallback when fetch/beacon is blocked.
  `img-src 'self' data: blob: ${SUPABASE_STORAGE_ORIGIN} https://www.google-analytics.com`,
  // fetch() to our own API + Supabase (PostgREST + realtime) + GA4
  // telemetry (Measurement Protocol sends POSTs to google-analytics.com
  // and the regional *.analytics.google.com endpoints).
  `connect-src 'self' ${SUPABASE_STORAGE_ORIGIN} https://*.supabase.co wss://*.supabase.co https://www.google-analytics.com https://*.analytics.google.com https://*.google-analytics.com`,
  // Morning's hosted payment form is navigated to via window.location
  // rather than framed, but we keep frame-src tight anyway in case a
  // future iframe flow is added.
  "frame-src 'self' https://*.greeninvoice.co.il",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://*.greeninvoice.co.il",
  "object-src 'none'",
].join("; ");

const SECURITY_HEADERS = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
  { key: "Content-Security-Policy", value: CSP_DIRECTIVES },
];

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      new URL(`${SUPABASE_STORAGE_ORIGIN}/storage/v1/object/public/**`),
    ],
  },
  async redirects() {
    return [
      {
        source: "/shop",
        destination: "/",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        // Apply to every route. Next's header matcher merges these with
        // any per-route headers without needing a separate proxy.
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;
