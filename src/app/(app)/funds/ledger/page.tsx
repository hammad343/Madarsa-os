import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { getDb } from "@/db";
import { formatDateUr, formatRs } from "@/lib/format";
import { FINANCE_ROLES, listFunds, listLedgerEntries, PURPOSE_LABEL_UR } from "@/lib/ledger";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = {
  income: "آمدنی",
  expense: "خرچ",
  transfer: "منتقلی",
};

/** Ledger list with filters (fund, type, date range). Server-rendered; filter form is a plain GET form. */
export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ fundId?: string; type?: string; from?: string; to?: string }>;
}) {
  const user = await requireRole(...FINANCE_ROLES);
  const branchId = await getActiveBranchId(getDb(), user);
  const sp = await searchParams;
  const fundId = Number(sp.fundId ?? "");
  const type = sp.type === "income" || sp.type === "expense" || sp.type === "transfer" ? sp.type : undefined;
  const [entries, funds] = await Promise.all([
    listLedgerEntries(getDb(), branchId, {
      fundId: Number.isInteger(fundId) && fundId > 0 ? fundId : undefined,
      type,
      from: sp.from ? new Date(`${sp.from}T00:00:00`) : undefined,
      to: sp.to ? new Date(`${sp.to}T23:59:59`) : undefined,
    }),
    listFunds(getDb(), branchId),
  ]);

  return (
    <div className="space-y-6">
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold">لیجر</h1>
          <p className="text-stone-600 mt-1">پیسے کی ہر حرکت کا ریکارڈ — آمدنی، خرچ اور منتقلی۔</p>
        </div>
        <Link href="/funds/new" className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-teal-800">
          نئی انٹری
        </Link>
      </header>

      <form method="get" className="bg-white rounded-xl border p-4 flex gap-3 flex-wrap items-end">
        <label className="block">
          <span className="block mb-1 text-sm font-semibold">فنڈ</span>
          <select name="fundId" defaultValue={sp.fundId ?? ""} className="border rounded-lg px-3 py-2 bg-white">
            <option value="">تمام فنڈز</option>
            {funds.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nameUr}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="block mb-1 text-sm font-semibold">قسم</span>
          <select name="type" defaultValue={sp.type ?? ""} className="border rounded-lg px-3 py-2 bg-white">
            <option value="">تمام</option>
            <option value="income">آمدنی</option>
            <option value="expense">خرچ</option>
            <option value="transfer">منتقلی</option>
          </select>
        </label>
        <label className="block">
          <span className="block mb-1 text-sm font-semibold">سے</span>
          <input type="date" name="from" defaultValue={sp.from ?? ""} className="border rounded-lg px-3 py-2" />
        </label>
        <label className="block">
          <span className="block mb-1 text-sm font-semibold">تک</span>
          <input type="date" name="to" defaultValue={sp.to ?? ""} className="border rounded-lg px-3 py-2" />
        </label>
        <button type="submit" className="bg-stone-800 text-white px-4 py-2 rounded-lg hover:bg-stone-700">
          فلٹر کریں
        </button>
      </form>

      <div className="bg-white rounded-xl border overflow-x-auto">
        {entries.length === 0 ? (
          <p className="p-5 text-stone-600">کوئی انٹری نہیں ملی۔</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-stone-50 text-right">
                <th className="px-3 py-2">تاریخ</th>
                <th className="px-3 py-2">فنڈ</th>
                <th className="px-3 py-2">قسم</th>
                <th className="px-3 py-2">تفصیل</th>
                <th className="px-3 py-2">رقم</th>
                <th className="px-3 py-2">حالت</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-b last:border-0">
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatDateUr(e.date.toISOString().slice(0, 10))}
                    {e.hijriDate && <span className="block text-xs text-stone-500">{e.hijriDate}</span>}
                  </td>
                  <td className="px-3 py-2">{e.fundNameUr}</td>
                  <td className="px-3 py-2">
                    {TYPE_LABEL[e.type] ?? e.type}
                    {e.category && e.category !== "transfer" && (
                      <span className="block text-xs text-stone-500">{PURPOSE_LABEL_UR[e.category] ?? e.category}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">{e.description ?? "—"}</td>
                  <td
                    className={`px-3 py-2 font-bold whitespace-nowrap ${
                      e.type === "income" || e.direction === "in" ? "text-green-700" : "text-red-700"
                    }`}
                  >
                    {e.type === "income" || e.direction === "in" ? "+" : "−"}
                    {formatRs(e.amountPaisa)}
                  </td>
                  <td className="px-3 py-2">
                    {e.transferStatus === "pending" ? (
                      <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-bold">زیر التوا</span>
                    ) : e.transferStatus === "approved" ? (
                      <span className="text-xs bg-green-100 text-green-800 px-2 py-0.5 rounded-full font-bold">منظور</span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
