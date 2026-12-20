/**
 * /hostel — Hostel rooms + assignments + mess. Ustad sees EMPTY (spec §7).
 */
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { formatDateUr, formatRs, messCategoryUr, monthNameUr } from "@/lib/format";
import { listAssignments, listHostelBills, listRooms, messSummaryForMonth } from "@/lib/hostel";
import { MonthPicker, UstadEmpty } from "../ui";
import { AddRoomForm, AssignForm, MessExpenseForm, WaiverButton } from "./hostel-client";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ month?: string; year?: string }>;

export default async function HostelPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) return null;
  if (user.role === "ustad") return <UstadEmpty title="ہاسٹل / میس" />;

  const params = await searchParams;
  const now = new Date();
  const month = Number(params.month ?? now.getMonth() + 1);
  const year = Number(params.year ?? now.getFullYear());

  const db = getDb();
  const branchId = await getActiveBranchId(db, user);
  const [rooms, assignments, mess, bills] = await Promise.all([
    listRooms(db, branchId),
    listAssignments(db, branchId),
    messSummaryForMonth(db, branchId, month, year),
    listHostelBills(db, branchId, month, year),
  ]);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h1 className="text-3xl font-bold">ہاسٹل / میس</h1>
        <MonthPicker />
      </div>
      <p className="text-stone-600 mb-4">
        {monthNameUr(month)} {year} — ہاسٹل چھوٹ زکوٰۃ سے صرف مستحق طالب علم کا ہو سکتا ہے؛ مخلوط میس کا خرچ زکوٰۃ
        سے منع ہے۔
      </p>

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">کمرے</h2>
        <AddRoomForm />
        {rooms.length === 0 ? (
          <p className="text-stone-600 mt-3">ابھی کوئی کمرہ درج نہیں ہے۔</p>
        ) : (
          <ul className="mt-3 space-y-1 text-sm">
            {rooms.map((r) => (
              <li key={r.id} className="flex justify-between border-b last:border-0 py-2">
                <span className="font-semibold">کمرہ {r.roomNo}</span>
                <span>
                  {r.occupants}/{r.capacity} رہائشی
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="bg-white rounded-xl border p-5 mt-4">
        <h2 className="text-xl font-bold mb-3">رہائش (طالب علم — کمرہ)</h2>
        <AssignForm rooms={rooms} />
        {assignments.length === 0 ? (
          <p className="text-stone-600 mt-3">ابھی کوئی رہائش درج نہیں ہے۔</p>
        ) : (
          <div className="overflow-x-auto mt-3">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-stone-50 text-right">
                  <th className="p-2">طالب علم</th>
                  <th className="p-2">کمرہ</th>
                  <th className="p-2">شروع</th>
                  <th className="p-2">ماہانہ بورڈنگ</th>
                  <th className="p-2">حیثیت</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((a) => (
                  <tr key={a.id} className="border-b last:border-0">
                    <td className="p-2 font-semibold">{a.studentName}</td>
                    <td className="p-2">{a.roomNo}</td>
                    <td className="p-2">{formatDateUr(a.startDate)}</td>
                    <td className="p-2">{a.boardingChargePaisa !== null ? formatRs(a.boardingChargePaisa) : "—"}</td>
                    <td className="p-2">{a.endDate ? `ختم (${formatDateUr(a.endDate)})` : "جاری"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="bg-white rounded-xl border p-5 mt-4">
        <h2 className="text-xl font-bold mb-3">میس — {monthNameUr(month)}</h2>
        <p className="text-sm mb-1">
          کل خرچ: <strong>{formatRs(mess.totalPaisa)}</strong> — رہائشی: {mess.residents} — فی کس:{" "}
          <strong>{formatRs(mess.perHeadPaisa)}</strong>
        </p>
        {Object.keys(mess.byCategory).length > 0 && (
          <ul className="text-sm text-stone-600 mb-3">
            {Object.entries(mess.byCategory).map(([cat, amount]) => (
              <li key={cat}>
                {messCategoryUr(cat)}: {formatRs(amount)}
              </li>
            ))}
          </ul>
        )}
        <MessExpenseForm />
      </section>

      <section className="bg-white rounded-xl border p-5 mt-4">
        <h2 className="text-xl font-bold mb-3">ہاسٹل بورڈنگ بل — {monthNameUr(month)}</h2>
        {bills.length === 0 ? (
          <p className="text-stone-600">اس مہینے کوئی بورڈنگ بل نہیں ہے۔</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-stone-50 text-right">
                  <th className="p-2">طالب علم</th>
                  <th className="p-2">مستحق</th>
                  <th className="p-2">رقم</th>
                  <th className="p-2">حیثیت</th>
                  <th className="p-2">چھوٹ</th>
                </tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id} className="border-b last:border-0">
                    <td className="p-2 font-semibold">{b.studentName}</td>
                    <td className="p-2">{b.isMustahiq ? "جی ہاں" : "نہیں"}</td>
                    <td className="p-2">{formatRs(b.amountPaisa)}</td>
                    <td className="p-2">{b.status === "waived" ? "معاف شدہ" : b.status === "paid" ? "ادا شدہ" : "باقی"}</td>
                    <td className="p-2">
                      {b.status === "unpaid" && <WaiverButton billId={b.id} isMustahiq={b.isMustahiq} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-stone-500 mt-2">
          غیر مستحق طالب علم کا چھوٹ زکوٰۃ سے نہیں ہو سکتا — سرور خود اسے روک دیتا ہے۔
        </p>
      </section>
    </div>
  );
}
