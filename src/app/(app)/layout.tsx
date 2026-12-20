import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { BRANCH_COOKIE, listBranches, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import BranchSwitcher from "./branches/BranchSwitcher";

export const dynamic = "force-dynamic";

/**
 * App shell (module E): top nav + branch switcher for every module page
 * under (app). The dashboard at "/" renders the same nav inline (it lives
 * outside this route group in the scaffold).
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const db = getDb();
  const cookieStore = await cookies();
  const [allBranches, activeId] = await Promise.all([
    listBranches(db),
    resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value)),
  ]);

  const nav: { href: string; label: string }[] = [
    { href: "/", label: "ڈیش بورڈ" },
    { href: "/students", label: "طلبہ" },
    { href: "/attendance", label: "حاضری" },
    { href: "/hifz", label: "حفظ" },
    { href: "/fees", label: "فیس" },
    { href: "/funds", label: "فنڈز" },
    { href: "/funds/ledger", label: "لیجر" },
    { href: "/receipts", label: "رسیدیں" },
    { href: "/donors", label: "عطیہ دہندگان" },
    { href: "/payroll", label: "تنخواہ" },
    { href: "/hostel", label: "ہاسٹل" },
    { href: "/wifaq", label: "وفاق" },
    { href: "/reports", label: "رپورٹس" },
    { href: "/masjid", label: "مسجد" },
    { href: "/branches", label: "شاخیں" },
    { href: "/notices", label: "نوٹس" },
  ];
  if (user.role === "muhtamim" || user.role === "nazim") {
    nav.push({ href: "/settings", label: "ترتیبات" });
  }

  return (
    <div className="min-h-screen">
      <header className="bg-teal-800 text-white sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3 justify-between">
          <nav className="flex flex-wrap gap-1" aria-label="اہم صفحات">
            {nav.map((n) => (
              <a key={n.href} href={n.href} className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <BranchSwitcher branches={allBranches} activeId={activeId} disabled={user.role === "ustad"} />
            <form action="/api/auth/logout" method="post">
              <button type="submit" className="text-sm underline hover:text-teal-100">
                لاگ آؤٹ
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="max-w-5xl mx-auto p-4 sm:p-6">{children}</main>
    </div>
  );
}
