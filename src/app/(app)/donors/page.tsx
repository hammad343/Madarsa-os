import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { getDb } from "@/db";
import { formatDateUr, formatRs } from "@/lib/format";
import { FINANCE_ROLES } from "@/lib/ledger";
import { listDonors } from "@/lib/donors";

export const dynamic = "force-dynamic";

/** Donor directory — name, phone, lifetime giving, active pledges. */
export default async function DonorsPage() {
  const user = await requireRole(...FINANCE_ROLES);
  const branchId = await getActiveBranchId(getDb(), user);
  const donors = await listDonors(getDb(), branchId);

  return (
    <div className="space-y-6">
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold">عطیہ دہندگان</h1>
          <p className="text-stone-600 mt-1">ڈونر ڈائریکٹری — عطیات کی تاریخ، وعدے اور ماہانہ بیان۔</p>
        </div>
        <Link href="/donors/new" className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-teal-800">
          نیا عطیہ دہندہ
        </Link>
      </header>

      <div className="bg-white rounded-xl border overflow-x-auto">
        {donors.length === 0 ? (
          <p className="p-5 text-stone-600">ابھی کوئی عطیہ دہندہ درج نہیں۔ پہلا ڈونر شامل کریں۔</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-stone-50 text-right">
                <th className="px-3 py-2">نام</th>
                <th className="px-3 py-2">فون</th>
                <th className="px-3 py-2">کل عطیات</th>
                <th className="px-3 py-2">رسیدیں</th>
                <th className="px-3 py-2">آخری عطیہ</th>
                <th className="px-3 py-2">فعال وعدے</th>
              </tr>
            </thead>
            <tbody>
              {donors.map((d) => (
                <tr key={d.id} className="border-b last:border-0 hover:bg-stone-50">
                  <td className="px-3 py-2 font-bold">
                    <Link href={`/donors/${d.id}`} className="text-teal-800 hover:underline">
                      {d.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2" dir="ltr">
                    {d.phone ?? "—"}
                  </td>
                  <td className="px-3 py-2 font-bold whitespace-nowrap">{formatRs(d.totalGivenPaisa)}</td>
                  <td className="px-3 py-2">{d.receiptCount}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {d.lastDonationAt ? formatDateUr(d.lastDonationAt.toISOString().slice(0, 10)) : "—"}
                  </td>
                  <td className="px-3 py-2">{d.activePledgeCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
