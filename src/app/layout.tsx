import type { Metadata } from "next";
import { Syne, DM_Sans, Heebo } from "next/font/google";
import "./globals.css";
import WhatsAppButton from "@/components/layout/WhatsAppButton";
import NagishLi from "@/components/layout/NagishLi";
import GoogleAnalytics from "@/components/analytics/GoogleAnalytics";
import CookieConsent from "@/components/analytics/CookieConsent";

const syne = Syne({
  variable: "--font-syne",
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
});

const heebo = Heebo({
  variable: "--font-heebo",
  subsets: ["hebrew", "latin"],
  weight: ["300", "400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Vintage Store — חנות וינטג׳ מובחרת",
  description:
    "חנות וינטג׳ מובחרת לנשים וגברים. בגדי Y2K, שנות ה-90 וסגנונות קלאסיים. משלוח לכל הארץ.",
  keywords: ["וינטג", "בגדים משומשים", "Y2K", "90s", "אופנה", "ישראל"],
  openGraph: {
    title: "Vintage Store",
    description: "חנות וינטג׳ מובחרת — Y2K, שנות ה-90 ועוד",
    locale: "he_IL",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="he"
      dir="rtl"
      className={`${syne.variable} ${dmSans.variable} ${heebo.variable} h-full antialiased`}
    >
      <body
        style={{
          fontFamily: "var(--font-heebo), sans-serif",
          backgroundColor: "#FFFFFF",
          color: "#000000",
        }}
      >
        <div className="min-h-screen flex flex-col pt-20 md:pt-24">{children}</div>
        <NagishLi />
        {/* Global floating WhatsApp CTA — hides itself on /admin routes. */}
        <WhatsAppButton />
        {/* GA4 pageview tracking — also hidden on /admin. */}
        <GoogleAnalytics />
        {/* Cookie consent banner — gates GA4 until user accepts. */}
        <CookieConsent />
      </body>
    </html>
  );
}
