/**
 * /payroll — Staff list + this month's payroll. Ustad sees EMPTY (spec §7).
 * Server-rendered; the add-staff form is a small client component.
 */
import Link from "next/link";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { formatRs, monthNameUr, staffRoleUr } from "@/lib/format";
import { listPayrollForMonth, listStaff, openAdvanceTotal } from "@/lib/payroll";
import { MonthPicker, UstadEmpty } from "../ui";
import { AddStaffForm } from "./payroll-client";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ month?: string; year?: string }>;

export default async function PayrollPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) return null;
  if (user.role === "ustad") return <UstadEmpty title="تنخواہ" />;

  const params = await searchParams;
  const now = new Date();
  const month = Number(params.month ?? now.getMonth() + 1);
  const year = Number(params.year ?? now.getFullYear());

  const db = getDb();
  const branchId = await getActiveBranchId(db, user);
  const members = await listStaff(db, branchId);
  const payrollRows = await listPayrollForMonth(db, branchId, month, year);
  const rows = [];
  for (const m of members) {
    rows.push({
      ...m,
      payroll: payrollRows.find((p) => p.staffId === m.id) ?? null,
      openAdvancePaisa: await openAdvanceTotal(db, branchId, m.id),
    });
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h1 className="text-3xl font-bold">تنخواہ</h1>
        <MonthPicker />
      </div>
      <p className="text-stone-600 mb-4">
        {monthNameUr(month)} {year} — تنخواہ عمومی فنڈ سے دی جاتی ہے؛ زکوٰۃ سے تنخواہ نہیں دی جا سکتی۔
      </p>

      <AddStaffForm />

      {rows.length === 0 ? (
        <div className="bg-white rounded-xl border p-6 text-center text-stone-600 mt-4">
          ابھی کوئی عملہ درج نہیں ہے۔ اوپر سے پہلا رکن شامل کریں۔
        </div>
      ) : (
        <div className="bg-white rounded-xl border overflow-x-auto mt-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-stone-50 text-right">
                <th className="p-3">نام</th>
                <th className="p-3">عہدہ</th>
                <th className="p-3">ماہانہ تنخواہ</th>
                <th className="p-3">کھلا ایڈوانس</th>
                <th className="p-3">خالص تنخواہ</th>
                <th className="p-3">حیثیت</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="p-3 font-semibold">{r.name}</td>
                  <td className="p-3">{staffRoleUr(r.role)}</td>
                  <td className="p-3">{formatRs(r.salaryPaisa)}</td>
                  <td className="p-3">{formatRs(r.openAdvancePaisa)}</td>
                  <td className="p-3">{r.payroll ? formatRs(r.payroll.netPayPaisa) : "—"}</td>
                  <td className="p-3">{r.payroll ? (r.payroll.status === "paid" ? "ادا شدہ" : "مسودہ") : "حساب نہیں ہوا"}</td>
                  <td className="p-3">
                    <Link href={`/payroll/${r.id}?month=${month}&year=${year}`} className="text-teal-700 underline">
                      تفصیل / پے سلپ
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
