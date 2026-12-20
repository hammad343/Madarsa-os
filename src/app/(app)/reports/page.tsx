/**
 * /reports — Committee reports: monthly fund balances per fund
 * (opening / income / expense / closing, audit-ready), monthly attendance
 * summary (<75% flags), and the consolidated multi-branch report.
 * Masjid is always a separate section — never folded into madrasa totals.
 * Ustad sees EMPTY (spec §7).
 */
import Link from "next/link";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { formatRs, monthNameUr } from "@/lib/format";
import {
  getAttendanceSummary,
  getConsolidatedReport,
  getMonthlyFundReport,
  listAllBranches,
  sumFundReports,
} from "@/lib/reports";
import { MonthPicker, UstadEmpty } from "../ui";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ month?: string; year?: string; tab?: string }>;

function FundTable({
  title,
  funds,
}: {
  title: string;
  funds: { fundNameUr: string; openingPaisa: number; incomePaisa: number; expensePaisa: number; closingPaisa: number }[];
}) {
  const totals = sumFundReports(
    funds.map((f) => ({
      fundId: 0,
      fundCode: "umoomi" as const,
      fundNameUr: f.fundNameUr,
      kind: "madrasa" as const,
      openingPaisa: f.openingPaisa,
      incomePaisa: f.incomePaisa,
      expensePaisa: f.expensePaisa,
      closingPaisa: f.closingPaisa,
    })),
  );
  return (
    <section className="bg-white rounded-xl border p-5 mt-4">
      <h2 className="text-xl font-bold mb-3">{title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-stone-50 text-right">
              <th className="p-2">فنڈ</th>
              <th className="p-2">ابتدائی</th>
              <th className="p-2">آمدنی</th>
              <th className="p-2">خرچ</th>
              <th className="p-2">اختتامی</th>
            </tr>
          </thead>
          <tbody>
            {funds.map((f) => (
              <tr key={f.fundNameUr} className="border-b last:border-0">
                <td className="p-2 font-semibold">{f.fundNameUr}</td>
                <td className="p-2">{formatRs(f.openingPaisa)}</td>
                <td className="p-2">{formatRs(f.incomePaisa)}</td>
                <td className="p-2">{formatRs(f.expensePaisa)}</td>
                <td className="p-2 font-semibold">{formatRs(f.closingPaisa)}</td>
              </tr>
            ))}
            <tr className="font-bold bg-stone-50">
              <td className="p-2">کل</td>
              <td className="p-2">{formatRs(totals.openingPaisa)}</td>
              <td className="p-2">{formatRs(totals.incomePaisa)}</td>
              <td className="p-2">{formatRs(totals.expensePaisa)}</td>
              <td className="p-2">{formatRs(totals.closingPaisa)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) return null;
  if (user.role === "ustad") return <UstadEmpty title="کمیٹی رپورٹس" />;

  const params = await searchParams;
  const now = new Date();
  const month = Number(params.month ?? now.getMonth() + 1);
  const year = Number(params.year ?? now.getFullYear());
  const tab = params.tab ?? "monthly";

  const db = getDb();
  const branchId = await getActiveBranchId(db, user);

  const tabs = [
    { key: "monthly", label: "ماہانہ فنڈ رپورٹ" },
    { key: "attendance", label: "حاضری کا خلاصہ" },
    { key: "consolidated", label: "مشترکہ رپورٹ (تمام شاخیں)" },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h1 className="text-3xl font-bold">کمیٹی رپورٹس</h1>
        <MonthPicker />
      </div>
      <p className="text-stone-600 mb-4">
        {monthNameUr(month)} {year}
      </p>

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/reports?tab=${t.key}&month=${month}&year=${year}`}
            className={`px-4 py-2 rounded-lg text-sm ${tab === t.key ? "bg-teal-700 text-white" : "bg-white border"}`}
          >
            {t.label}
          </Link>
        ))}
        <Link href="/reports/peira" className="px-4 py-2 rounded-lg text-sm bg-white border">
          PEIRA ایکسپورٹ
        </Link>
      </div>

      {tab === "monthly" && <MonthlyTab db={db} branchId={branchId} month={month} year={year} />}
      {tab === "attendance" && <AttendanceTab db={db} branchId={branchId} month={month} year={year} />}
      {tab === "consolidated" && (
        <ConsolidatedTab db={db} user={user} branchId={branchId} month={month} year={year} />
      )}
    </div>
  );
}

async function MonthlyTab({
  db,
  branchId,
  month,
  year,
}: {
  db: ReturnType<typeof getDb>;
  branchId: number;
  month: number;
  year: number;
}) {
  const funds = await getMonthlyFundReport(db, branchId, month, year);
  const madrasa = funds.filter((f) => f.kind === "madrasa");
  const masjid = funds.filter((f) => f.kind === "masjid");
  return (
    <div>
      <FundTable title="مدرسہ فنڈز" funds={madrasa} />
      <FundTable title="مسجد فنڈز (الگ حصہ — مدرسہ کے کل میں شامل نہیں)" funds={masjid} />
      <p className="text-xs text-stone-500 mt-3">
        ہر فنڈ: اختتامی = ابتدائی + آمدنی − خرچ۔ مسجد کا پیسہ مدرسہ کے بیلنس میں کبھی شامل نہیں ہوتا۔
      </p>
    </div>
  );
}

async function AttendanceTab({
  db,
  branchId,
  month,
  year,
}: {
  db: ReturnType<typeof getDb>;
  branchId: number;
  month: number;
  year: number;
}) {
  const summary = await getAttendanceSummary(db, branchId, month, year);
  return (
    <section className="bg-white rounded-xl border p-5 mt-4">
      <h2 className="text-xl font-bold mb-3">حاضری کا خلاصہ — {monthNameUr(month)}</h2>
      {summary.length === 0 ? (
        <p className="text-stone-600">اس مہینے کوئی حاضری درج نہیں ہے۔</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-stone-50 text-right">
                <th className="p-2">طالب علم</th>
                <th className="p-2">درجہ</th>
                <th className="p-2">حاضر</th>
                <th className="p-2">غیر حاضر</th>
                <th className="p-2">چھٹی</th>
                <th className="p-2">فیصد</th>
                <th className="p-2">جھنڈا</th>
              </tr>
            </thead>
            <tbody>
              {summary.map((s) => (
                <tr key={s.studentId} className="border-b last:border-0">
                  <td className="p-2 font-semibold">{s.studentName}</td>
                  <td className="p-2">{s.className ?? "—"}</td>
                  <td className="p-2">{s.present}</td>
                  <td className="p-2">{s.absent}</td>
                  <td className="p-2">{s.leave}</td>
                  <td className="p-2">{s.percentage === null ? "—" : `${s.percentage}%`}</td>
                  <td className="p-2">
                    {s.flagged ? <span className="text-red-700 font-bold">75% سے کم</span> : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-stone-500 mt-3">
        چھٹی والے دن فیصد میں شامل نہیں ہوتے۔ بالکل 75% پر جھنڈا نہیں لگتا — صرف 75% سے کم پر۔
      </p>
    </section>
  );
}

async function ConsolidatedTab({
  db,
  user,
  branchId,
  month,
  year,
}: {
  db: ReturnType<typeof getDb>;
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  branchId: number;
  month: number;
  year: number;
}) {
  const branchIds =
    user.role === "accountant" ? [branchId] : (await listAllBranches(db)).map((b) => b.id);
  const report = await getConsolidatedReport(db, branchIds, month, year);
  return (
    <div>
      {report.branches.map((b) => (
        <div key={b.branchId}>
          <FundTable
            title={`${b.branchName} — مدرسہ فنڈز`}
            funds={b.funds.filter((f) => f.kind === "madrasa")}
          />
          <FundTable
            title={`${b.branchName} — مسجد فنڈز (الگ)`}
            funds={b.funds.filter((f) => f.kind === "masjid")}
          />
        </div>
      ))}
      <section className="bg-white rounded-xl border p-5 mt-4">
        <h2 className="text-xl font-bold mb-3">مشترکہ کل (تمام شاخیں)</h2>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between border-b py-1">
            <dt>مدرسہ — اختتامی کل</dt>
            <dd className="font-bold">{formatRs(report.madrasaTotals.closingPaisa)}</dd>
          </div>
          <div className="flex justify-between border-b py-1">
            <dt>مسجد — اختتامی کل (الگ)</dt>
            <dd className="font-bold">{formatRs(report.masjidTotals.closingPaisa)}</dd>
          </div>
          <div className="flex justify-between py-1 text-stone-600">
            <dt>مدرسہ — ابتدائی کل</dt>
            <dd>{formatRs(report.madrasaTotals.openingPaisa)}</dd>
          </div>
          <div className="flex justify-between py-1 text-stone-600">
            <dt>مدرسہ — آمدنی کل</dt>
            <dd>{formatRs(report.madrasaTotals.incomePaisa)}</dd>
          </div>
          <div className="flex justify-between py-1 text-stone-600">
            <dt>مدرسہ — خرچ کل</dt>
            <dd>{formatRs(report.madrasaTotals.expensePaisa)}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
