import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { BRANCH_COOKIE, getConsolidatedCommitteeReport, listBranches, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { formatRs } from "@/lib/format";
import { CreateBranchForm } from "./BranchForms";
import BranchSwitcher from "./BranchSwitcher";

export const dynamic = "force-dynamic";

/** Branches page — switch, create (Muhtamim only), consolidated committee report. */
export default async function BranchesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const db = getDb();
  const cookieStore = await cookies();
  const [allBranches, activeId, report] = await Promise.all([
    listBranches(db),
    resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value)),
    user.role === "ustad" ? null : getConsolidatedCommitteeReport(db),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold">شاخیں</h1>
        <p className="text-stone-600 mt-1">ہر شاخ کا ڈیٹا الگ ہے — ایک شاخ کا ڈیٹا دوسری میں نظر نہیں آتا۔</p>
      </header>

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">موجودہ شاخ</h2>
        <BranchSwitcher branches={allBranches} activeId={activeId} disabled={user.role === "ustad"} />
        <ul className="mt-4 divide-y">
          {allBranches.map((b) => (
            <li key={b.id} className="py-2 flex justify-between">
              <span>
                {b.name}
                {b.id === activeId ? " (موجودہ)" : ""}
              </span>
              <span className="text-stone-500">{b.city ?? ""}</span>
            </li>
          ))}
        </ul>
        {user.role === "muhtamim" && (
          <div className="mt-4 border-t pt-4">
            <CreateBranchForm />
          </div>
        )}
        {user.role !== "muhtamim" && (
          <p className="text-sm text-stone-500 mt-4">نئی شاخ صرف مہتمم بنا سکتا ہے۔</p>
        )}
      </section>

      {report && (
        <section className="bg-white rounded-xl border p-5">
          <h2 className="text-xl font-bold mb-3">مجموعی کمیٹی رپورٹ — سب شاخیں</h2>
          <p className="text-sm text-stone-600 mb-4">
            مدرسہ اور مسجد کے مجموعے الگ الگ ہیں — مسجد کی رقم کبھی مدرسہ کے مجموعے میں نہیں آتی۔
          </p>
          {report.branches.map((b) => (
            <div key={b.branchId} className="border rounded-lg p-4 mb-3">
              <h3 className="font-bold text-lg">{b.branchName}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                <div>
                  <p className="font-semibold">مدرسہ</p>
                  <ul className="text-sm space-y-1 mt-1">
                    {b.madrasa.map((f) => (
                      <li key={f.fundId} className="flex justify-between">
                        <span>{f.code}</span>
                        <span>{formatRs(f.closingPaisa)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm font-bold mt-1">مجموعہ: {formatRs(b.madrasaClosingPaisa)}</p>
                </div>
                <div>
                  <p className="font-semibold">مسجد (الگ حصہ)</p>
                  <ul className="text-sm space-y-1 mt-1">
                    {b.masjid.map((f) => (
                      <li key={f.fundId} className="flex justify-between">
                        <span>{f.code}</span>
                        <span>{formatRs(f.closingPaisa)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm font-bold mt-1">مجموعہ: {formatRs(b.masjidClosingPaisa)}</p>
                </div>
              </div>
            </div>
          ))}
          <p className="font-bold">
            کل مدرسہ: {formatRs(report.totals.madrasaClosingPaisa)} · کل مسجد: {formatRs(report.totals.masjidClosingPaisa)}
          </p>
        </section>
      )}
    </div>
  );
}
