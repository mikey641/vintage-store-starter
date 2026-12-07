import Link from "next/link";

export default function Footer() {
  return (
    <footer
      className="mt-auto border-t"
      style={{ borderColor: "#ECECEC", backgroundColor: "#FFFFFF" }}
    >
      <div
        className="grid grid-cols-2 md:grid-cols-4 gap-8"
        style={{ maxWidth: "80rem", margin: "0 auto", padding: "2.5rem 1rem" }}
      >
        <div className="col-span-2 md:col-span-1">
          <span
            className="text-xl font-bold"
            style={{ fontFamily: "var(--font-syne)" }}
          >
            VINTAGE STORE
          </span>
          <p className="mt-2 text-sm" style={{ color: "#6B6B6B" }}>
            חנות וינטג׳ מובחרת. Y2K, שנות ה-90 ועוד.
          </p>
        </div>

        <div>
          <h4 className="font-semibold mb-3 text-sm">חנות</h4>
          <ul className="space-y-2 text-sm" style={{ color: "#6B6B6B" }}>
            <li><Link href="/shop" className="hover:text-black transition-colors">כל הפריטים</Link></li>
            <li><Link href="/shop?gender=women" className="hover:text-black transition-colors">נשים</Link></li>
            <li><Link href="/shop?gender=men" className="hover:text-black transition-colors">גברים</Link></li>
            <li><Link href="/shop?era=y2k" className="hover:text-black transition-colors">Y2K</Link></li>
          </ul>
        </div>

        <div>
          <h4 className="font-semibold mb-3 text-sm">מידע</h4>
          <ul className="space-y-2 text-sm" style={{ color: "#6B6B6B" }}>
            <li><Link href="/about" className="hover:text-black transition-colors">אודותינו</Link></li>
            <li><Link href="/faq" className="hover:text-black transition-colors">משלוחים והחזרות</Link></li>
            <li><Link href="/accessibility" className="hover:text-black transition-colors">הצהרת נגישות</Link></li>
            <li><Link href="/terms" className="hover:text-black transition-colors">תקנון</Link></li>
            <li><Link href="/privacy" className="hover:text-black transition-colors">מדיניות פרטיות</Link></li>
          </ul>
        </div>

        <div>
          <h4 className="font-semibold mb-3 text-sm">צרו קשר</h4>
          <ul className="space-y-2 text-sm" style={{ color: "#6B6B6B" }}>
            <li>
              <a
                href="https://wa.me/972500000000"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-black transition-colors"
              >
                WhatsApp
              </a>
            </li>
            <li>
              <a
                href="https://instagram.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-black transition-colors"
              >
                Instagram
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div
        className="border-t text-center text-xs py-4"
        style={{ borderColor: "#ECECEC", color: "#6B6B6B" }}
      >
        <span>© {new Date().getFullYear()} Vintage Store. כל הזכויות שמורות.</span>
      </div>
    </footer>
  );
}
