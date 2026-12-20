import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { getDb } from "@/db";
import { formatDateUr, formatRs, monthNameUr } from "@/lib/format";
import { FINANCE_ROLES, listFunds } from "@/lib/ledger";
import {
  buildStatementText,
  donorStatementWhatsAppLink,
  getDonorDetail,
  getDonorMonthlyStatement,
} from "@/lib/donors";
import { MonthPicker } from "../../ui";
import PledgeForm from "./PledgeForm";
import PledgeStatusButton from "./PledgeStatusButton";
import PrintButton from "./PrintButton";

export const dynamic = "force-dynamic";

const PLEDGE_STATUS_UR: Record<string, string> = {
  active: "فعال",
  fulfilled: "پورا ہو گیا",
  cancelled: "منسوخ",
};

/** Donor detail — info, giving history, pledges, monthly statement (text + print + wa.me). */
export default async function DonorDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string; year?: string }>;
}) {
  const user = await requireRole(...FINANCE_ROLES);
  const branchId = await getActiveBranchId(getDb(), user);
  const { id } = await params;
  const donorId = Number(id);
  if (!Number.isInteger(donorId) || donorId <= 0) notFound();
  const detail = await getDonorDetail(getDb(), branchId, donorId);
  if (!detail) notFound();
  const funds = await listFunds(getDb(), branchId);

  const sp = await searchParams;
  const now = new Date();
  const month = Number(sp.month ?? now.getMonth() + 1);
  const year = Number(sp.year ?? now.getFullYear());
  const validMonth = month >= 1 && month <= 12 ? month : now.getMonth() + 1;
  const validYear = year >= 2000 && year <= 2100 ? year : now.getFullYear();
  const statement = await getDonorMonthlyStatement(getDb(), branchId, donorId, validYear, validMonth);
  const statementText = statement ? buildStatementText(statement) : "";
  const statementWaLink = statement ? donorStatementWhatsAppLink(statement) : null;

  return (
    <div className="space-y-6">
      <style>{`@media print { .no-print { display: none !important; } body { background: white; } }`}</style>
      <div>
        <Link href="/donors" className="text-teal-800 hover:underline">
          ← تمام عطیہ دہندگان
        </Link>
        <h1 className="text-3xl font-bold mt-2">{detail.donor.name}</h1>
        <p className="text-stone-600 mt-1">
          {detail.donor.phone ? <span dir="ltr">{detail.donor.phone}</span> : "فون درج نہیں"}
          {detail.donor.address ? ` — ${detail.donor.address}` : ""}
        </p>
        {detail.donor.notes && <p className="text-stone-600">{detail.donor.notes}</p>}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="bg-white rounded-xl border p-5">
          <p className="text-stone-600 text-sm">کل عطیات</p>
          <p className="text-2xl font-bold">{formatRs(detail.totalGivenPaisa)}</p>
        </div>
        <div className="bg-white rounded-xl border p-5">
          <p className="text-stone-600 text-sm">رسیدیں</p>
          <p className="text-2xl font-bold">{detail.receiptCount}</p>
        </div>
        <div className="bg-white rounded-xl border p-5">
          <p className="text-stone-600 text-sm">فعال وعدے</p>
          <p className="text-2xl font-bold">{detail.pledges.filter((p) => p.status === "active").length}</p>
        </div>
      </div>

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">وعدے (Pledges)</h2>
        {detail.pledges.length === 0 ? (
          <p className="text-stone-600 mb-4">ابھی کوئی وعدہ درج نہیں۔</p>
        ) : (
          <ul className="space-y-3 mb-4">
            {detail.pledges.map((p) => (
              <li key={p.id} className="border rounded-lg p-3 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <p className="font-bold">
                    {p.fundNameUr} — {formatRs(p.amountPaisa)}
                    <span className="text-stone-600 font-normal">
                      {" "}
                      ({p.frequency === "monthly" ? "ماہانہ" : "ایک دفعہ"}
                      {p.dueDay ? `، ہر مہینے کی ${p.dueDay} تاریخ` : ""})
                    </span>
                  </p>
                  <p className="text-sm text-stone-600">حالت: {PLEDGE_STATUS_UR[p.status] ?? p.status}</p>
                </div>
                {p.status === "active" && (
                  <div className="flex gap-2">
                    <PledgeStatusButton pledgeId={p.id} status="fulfilled" label="پورا ہو گیا" />
                    <PledgeStatusButton pledgeId={p.id} status="cancelled" label="منسوخ کریں" />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <PledgeForm
          donorId={donorId}
          funds={funds.map((f) => ({ id: f.id, nameUr: f.nameUr, kind: f.kind }))}
        />
      </section>

      <section className="bg-white rounded-xl border p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
          <h2 className="text-xl font-bold">
            ماہانہ بیان — {monthNameUr(validMonth)} {validYear}
          </h2>
          <MonthPicker />
        </div>
        {statement && statement.count === 0 ? (
          <p className="text-stone-600">اس مہینے کوئی عطیہ درج نہیں ہوا۔</p>
        ) : (
          statement && (
            <>
              <pre className="whitespace-pre-wrap font-urdu bg-stone-50 border rounded-lg p-4 text-sm leading-8" dir="rtl">
                {statementText}
              </pre>
              <div className="flex gap-2 flex-wrap mt-3 no-print">
                <PrintButton />
                {statementWaLink ? (
                  <a
                    href={statementWaLink}
                    target="_blank"
                    rel="noreferrer"
                    className="bg-green-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-green-800"
                  >
                    واٹس ایپ پر شیئر کریں
                  </a>
                ) : (
                  <span className="text-sm text-stone-500 self-center">واٹس ایپ شیئر کے لیے ڈونر کا فون نمبر درکار ہے۔</span>
                )}
              </div>
            </>
          )
        )}
      </section>

      <section className="bg-white rounded-xl border overflow-x-auto">
        <h2 className="text-xl font-bold p-5 pb-0">عطیات کی تاریخ</h2>
        {detail.receipts.length === 0 ? (
          <p className="p-5 text-stone-600">ابھی کوئی عطیہ درج نہیں۔</p>
        ) : (
          <table className="w-full text-sm mt-3">
            <thead>
              <tr className="border-b bg-stone-50 text-right">
                <th className="px-3 py-2">رسید نمبر</th>
                <th className="px-3 py-2">فنڈ</th>
                <th className="px-3 py-2">رقم</th>
                <th className="px-3 py-2">تاریخ</th>
              </tr>
            </thead>
            <tbody>
              {detail.receipts.map((r) => (
                <tr key={r.id} className="border-b last:border-0 hover:bg-stone-50">
                  <td className="px-3 py-2 font-bold">
                    <Link href={`/receipts/${r.id}`} className="text-teal-800 hover:underline">
                      {r.serial}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{r.fundNameUr}</td>
                  <td className="px-3 py-2 font-bold whitespace-nowrap">{formatRs(r.amountPaisa)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatDateUr(r.receivedDate.toISOString().slice(0, 10))}
                    {r.hijriDate && <span className="block text-xs text-stone-500">{r.hijriDate}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
