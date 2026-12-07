import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ADMIN_COOKIE_NAME,
  verifyAdminSession,
} from "@/lib/adminSession";

async function isAuthenticated(): Promise<boolean> {
  // Verifies the HMAC-signed session token minted by /api/admin/login.
  // Must stay in sync with requireAdmin() — both delegate to
  // verifyAdminSession so there's no way for them to drift.
  const cookieStore = await cookies();
  return verifyAdminSession(cookieStore.get(ADMIN_COOKIE_NAME)?.value);
}

const NAV = [
  { href: "/admin", label: "דשבורד" },
  { href: "/admin/products", label: "מוצרים" },
  { href: "/admin/products/import", label: "ייבוא אצווה" },
  { href: "/admin/orders", label: "הזמנות" },
  { href: "/admin/inventory", label: "מלאי" },
  { href: "/admin/coupons", label: "קופונים" },
  { href: "/admin/newsletter", label: "רשימת תפוצה" },
  { href: "/admin/settings", label: "הגדרות" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const authed = await isAuthenticated();
  if (!authed) redirect("/admin/login");

  return (
    <div className="min-h-screen flex flex-col md:flex-row" style={{ backgroundColor: "#FFFFFF" }}>
      {/* Sidebar */}
      <aside
        className="md:w-56 md:min-h-screen flex-shrink-0 border-b md:border-b-0 md:border-l"
        style={{ backgroundColor: "#FAFAFA", borderColor: "#ECECEC" }}
      >
        <div className="p-5">
          <Link href="/" className="block text-lg font-bold mb-1" style={{ fontFamily: "var(--font-syne)" }}>
            VINTAGE STORE
          </Link>
          <p className="text-xs mb-6" style={{ color: "#6B6B6B" }}>ניהול</p>

          <nav className="space-y-1">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="block px-3 py-2 rounded-lg text-sm font-medium transition-colors hover:bg-[#ECECEC]"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="mt-8 pt-4 border-t" style={{ borderColor: "#ECECEC" }}>
            <form action="/api/admin/logout" method="POST">
              <button type="submit" className="text-xs hover:text-[#000000]" style={{ color: "#6B6B6B" }}>
                יציאה
              </button>
            </form>
          </div>
        </div>
      </aside>

      {/* Content */}
      <main className="flex-1 p-6">{children}</main>
    </div>
  );
}
