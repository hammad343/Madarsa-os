import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { getDb } from "@/db";
import { formatDateUr, formatRs } from "@/lib/format";
import { FINANCE_ROLES, listFunds } from "@/lib/ledger";
import { listReceipts, SERIES_LABEL_UR, type ReceiptSeries } from "@/lib/receipts";

export const dynamic = "force-dynamic";

const SERIES: ReceiptSeries[] = ["ZKT", "SDQ", "FTR", "TMR", "GEN", "MSJ"];

/** Receipts list with filters (fund, series). */
export default async function ReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<{ fundId?: string; series?: string }>;
}) {
  const user = await requireRole(...FINANCE_ROLES);
  const branchId = await getActiveBranchId(getDb(), user);
  const sp = await searchParams;
  const fundId = Number(sp.fundId ?? "");
  const series = (SERIES as string[]).includes(sp.series ?? "") ? (sp.series as ReceiptSeries) : undefined;
  const [receipts, funds] = await Promise.all([
    listReceipts(getDb(), branchId, {
      fundId: Number.isInteger(fundId) && fundId > 0 ? fundId : undefined,
      series,
    }),
    listFunds(getDb(), branchId),
  ]);

  return (
    <div className="space-y-6">
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold">رسیدیں</h1>
          <p className="text-stone-600 mt-1">ہر رسید کا نمبر خود آتا ہے — ہر فنڈ کی اپنی سیریز ہے۔</p>
        </div>
        <Link href="/receipts/new" className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-teal-800">
          نئی رسید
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
          <span className="block mb-1 text-sm font-semibold">سیریز</span>
          <select name="series" defaultValue={sp.series ?? ""} className="border rounded-lg px-3 py-2 bg-white">
            <option value="">تمام</option>
            {SERIES.map((s) => (
              <option key={s} value={s}>
                {s} — {SERIES_LABEL_UR[s]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="bg-stone-800 text-white px-4 py-2 rounded-lg hover:bg-stone-700">
          فلٹر کریں
        </button>
      </form>

      <div className="bg-white rounded-xl border overflow-x-auto">
        {receipts.length === 0 ? (
          <p className="p-5 text-stone-600">کوئی رسید نہیں ملی۔ پہلی رسید کاٹیں۔</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-stone-50 text-right">
                <th className="px-3 py-2">رسید نمبر</th>
                <th className="px-3 py-2">عطیہ دہندہ</th>
                <th className="px-3 py-2">فنڈ</th>
                <th className="px-3 py-2">رقم</th>
                <th className="px-3 py-2">تاریخ</th>
                <th className="px-3 py-2">واٹس ایپ</th>
              </tr>
            </thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.id} className="border-b last:border-0 hover:bg-stone-50">
                  <td className="px-3 py-2 font-bold">
                    <Link href={`/receipts/${r.id}`} className="text-teal-800 hover:underline">
                      {r.serial}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{r.donorName ?? "نامعلوم"}</td>
                  <td className="px-3 py-2">{r.fundNameUr}</td>
                  <td className="px-3 py-2 font-bold whitespace-nowrap">{formatRs(r.amountPaisa)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatDateUr(r.receivedDate.toISOString().slice(0, 10))}
                    {r.hijriDate && <span className="block text-xs text-stone-500">{r.hijriDate}</span>}
                  </td>
                  <td className="px-3 py-2">{r.whatsappSent ? "بھیجی گئی ✓" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
