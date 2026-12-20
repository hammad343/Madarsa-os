/**
 * /payroll/[staffId] — Staff detail + payslip view/print.
 * Shows attendance counts, advances, the computed payroll and the payslip.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { attendanceUr, formatDateUr, formatRs, monthNameUr, staffRoleUr } from "@/lib/format";
import {
  countStaffAttendance,
  getPayrollForMonth,
  getPayslip,
  getStaffAttendanceForMonth,
  getStaffById,
  listAdvances,
  openAdvanceTotal,
} from "@/lib/payroll";
import { UstadEmpty } from "../../ui";
import { PrintButton, StaffActions } from "./staff-client";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ staffId: string }>; searchParams: Promise<{ month?: string; year?: string }> };

export default async function StaffDetailPage({ params, searchParams }: Params) {
  const user = await getCurrentUser();
  if (!user) return null;
  if (user.role === "ustad") return <UstadEmpty title="تنخواہ" />;

  const { staffId } = await params;
  const sp = await searchParams;
  const now = new Date();
  const month = Number(sp.month ?? now.getMonth() + 1);
  const year = Number(sp.year ?? now.getFullYear());
  const id = Number(staffId);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const db = getDb();
  const branchId = await getActiveBranchId(db, user);
  const member = await getStaffById(db, branchId, id);
  if (!member) notFound();

  const [attRows, payrollRow, payslip, advances, openAdvance] = await Promise.all([
    getStaffAttendanceForMonth(db, branchId, id, month, year),
    getPayrollForMonth(db, branchId, id, month, year),
    getPayslip(db, branchId, id, month, year),
    listAdvances(db, branchId, id),
    openAdvanceTotal(db, branchId, id),
  ]);
  const counts = countStaffAttendance(attRows);

  return (
    <div>
      <Link href={`/payroll?month=${month}&year=${year}`} className="text-teal-700 underline text-sm">
        ← تنخواہ کی فہرست
      </Link>
      <h1 className="text-3xl font-bold mt-2">{member.name}</h1>
      <p className="text-stone-600">
        {staffRoleUr(member.role)} — ماہانہ تنخواہ {formatRs(member.salaryPaisa)} — {monthNameUr(month)} {year}
      </p>

      <div className="grid sm:grid-cols-2 gap-4 mt-5">
        <section className="bg-white rounded-xl border p-5">
          <h2 className="text-lg font-bold mb-3">حاضری — {monthNameUr(month)}</h2>
          <ul className="space-y-1 text-sm">
            <li>حاضر: {counts.present}</li>
            <li>غیر حاضر: {counts.absent}</li>
            <li>آدھا دن: {counts.halfDay}</li>
            <li>چھٹی: {counts.leave}</li>
          </ul>
          {attRows.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm max-h-40 overflow-y-auto">
              {attRows.map((r) => (
                <li key={r.date} className="flex justify-between border-b last:border-0 py-1">
                  <span>{formatDateUr(r.date)}</span>
                  <span>{attendanceUr(r.status)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-xl border p-5">
          <h2 className="text-lg font-bold mb-3">ایڈوانس</h2>
          <p className="text-sm mb-3">کھلا ایڈوانس: {formatRs(openAdvance)}</p>
          {advances.length === 0 ? (
            <p className="text-stone-600 text-sm">کوئی ایڈوانس نہیں۔</p>
          ) : (
            <ul className="space-y-1 text-sm max-h-40 overflow-y-auto">
              {advances.map((a) => (
                <li key={a.id} className="flex justify-between border-b last:border-0 py-1">
                  <span>
                    {formatDateUr(a.date)} {a.reason ? `— ${a.reason}` : ""}
                  </span>
                  <span>
                    {formatRs(a.amountPaisa)} ({a.status === "recovered" ? "وصول" : `باقی ${formatRs(a.amountPaisa - a.recoveredPaisa)}`})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <StaffActions
        staffId={id}
        month={month}
        year={year}
        payroll={payrollRow}
        openAdvancePaisa={openAdvance}
      />

      {payslip && (
        <section className="bg-white rounded-xl border p-5 mt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">پے سلپ — {payslip.slipNo}</h2>
            <PrintButton />
          </div>
          <dl className="mt-3 space-y-1 text-sm">
            <div className="flex justify-between border-b py-1">
              <dt>بنیادی تنخواہ</dt>
              <dd>{formatRs(payslip.baseSalaryPaisa)}</dd>
            </div>
            <div className="flex justify-between border-b py-1">
              <dt>غیر حاضری کی کٹوتی</dt>
              <dd>− {formatRs(payslip.attendanceDeductionPaisa)}</dd>
            </div>
            <div className="flex justify-between border-b py-1">
              <dt>ایڈوانس کی کٹوتی</dt>
              <dd>− {formatRs(payslip.advanceDeductionPaisa)}</dd>
            </div>
            <div className="flex justify-between border-b py-1">
              <dt>دیگر کٹوتی</dt>
              <dd>− {formatRs(payslip.otherDeductionPaisa)}</dd>
            </div>
            <div className="flex justify-between py-1 font-bold text-base">
              <dt>خالص تنخواہ</dt>
              <dd>{formatRs(payslip.netPayPaisa)}</dd>
            </div>
            <div className="flex justify-between py-1 text-stone-600">
              <dt>حیثیت</dt>
              <dd>{payslip.status === "paid" ? `ادا شدہ (${payslip.paidDate ? formatDateUr(payslip.paidDate) : ""})` : "مسودہ"}</dd>
            </div>
          </dl>
        </section>
      )}
    </div>
  );
}
