import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { BRANCH_COOKIE, getBranchSettings, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { formatRs } from "@/lib/format";
import {
  getFundBalances,
  getNamazTimings,
  getRecentMasjidExpenses,
  getRecentMasjidReceipts,
  getTodayMasjidAttendance,
  listMasjidStaff,
  masjidAccessForRole,
} from "@/lib/masjid";
import {
  AttendanceForm,
  ExpenseForm,
  ReceiptForm,
  SalaryForm,
  StaffForm,
  TimingsForm,
} from "./MasjidForms";

export const dynamic = "force-dynamic";

/** Masjid tab — separate funds, MSJ receipts, staff, expenses, timings. */
export default async function MasjidPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const db = getDb();
  const cookieStore = await cookies();
  const branchId = await resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
  const access = masjidAccessForRole(user.role);
  const settingsRow = await getBranchSettings(db, branchId);
  const timings = await getNamazTimings(db, branchId);

  const prayers: { key: string; label: string; value: string | null }[] = [
    { key: "fajr", label: "فجر", value: timings?.fajr ?? null },
    { key: "zuhr", label: "ظہر", value: timings?.zuhr ?? null },
    { key: "asr", label: "عصر", value: timings?.asr ?? null },
    { key: "maghrib", label: "مغرب", value: timings?.maghrib ?? null },
    { key: "isha", label: "عشاء", value: timings?.isha ?? null },
  ];

  // Ustad: timings ONLY — no receipts, expenses, staff or balances.
  if (!access.canSeeMoney) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">مسجد — نماز کے اوقات</h1>
        <section className="bg-white rounded-xl border p-5">
          <h2 className="text-xl font-bold mb-3">نماز کے اوقات</h2>
          <TimingsBoard prayers={prayers} jumuahTime={timings?.jumuahTime ?? null} jumuahKhateeb={timings?.jumuahKhateeb ?? null} />
          <p className="text-sm text-stone-500 mt-4">
            استاد صرف نماز کے اوقات دیکھ سکتا ہے — مسجد کے حسابات اس کے لیے بند ہیں۔
          </p>
        </section>
      </div>
    );
  }

  const [balances, receiptsList, expensesList, staffList, attendanceToday] = await Promise.all([
    getFundBalances(db, branchId, "masjid"),
    getRecentMasjidReceipts(db, branchId, 10),
    getRecentMasjidExpenses(db, branchId, 10),
    listMasjidStaff(db, branchId),
    getTodayMasjidAttendance(db, branchId),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold">مسجد</h1>
        <p className="text-stone-600 mt-1">
          مسجد کا حساب مدرسہ سے الگ ہے — مسجد کے فنڈز کبھی مدرسہ کے بیلنس میں نہیں آتے۔
        </p>
      </header>

      {/* Funds */}
      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">مسجد کے فنڈز</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {balances.map((b) => (
            <div key={b.fundId} className="border rounded-lg p-4">
              <p className="font-bold">{b.nameUr}</p>
              <p className="text-2xl mt-1">{formatRs(b.closingPaisa)}</p>
              <p className="text-sm text-stone-500">
                آمد: {formatRs(b.incomePaisa)} · خرچ: {formatRs(b.expensePaisa)}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Timings */}
      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">نماز کے اوقات + جمعہ بورڈ</h2>
        <TimingsBoard prayers={prayers} jumuahTime={timings?.jumuahTime ?? null} jumuahKhateeb={timings?.jumuahKhateeb ?? null} />
        {access.canEditTimings && (
          <div className="mt-4 border-t pt-4">
            <TimingsForm initial={timings} />
          </div>
        )}
      </section>

      {/* Receipts */}
      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">رسیدیں (MSJ)</h2>
        <ReceiptForm funds={balances} madrasaName={settingsRow?.madrasaName ?? "مدرسہ"} />
        <ul className="mt-4 divide-y">
          {receiptsList.length === 0 && <li className="py-2 text-stone-500">ابھی کوئی رسید نہیں ہے۔</li>}
          {receiptsList.map((r) => (
            <li key={r.id} className="py-2 flex flex-wrap justify-between gap-2">
              <span>
                <strong>{r.serial}</strong> · {r.donorName ?? "نامعلوم"} · {r.fundNameUr}
              </span>
              <span className="font-semibold">{formatRs(r.amountPaisa)}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Expenses */}
      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">اخراجات — بجلی / پانی / صفائی / مرمت / تعمیر</h2>
        <ExpenseForm funds={balances} />
        <ul className="mt-4 divide-y">
          {expensesList.length === 0 && <li className="py-2 text-stone-500">ابھی کوئی خرچ نہیں ہے۔</li>}
          {expensesList.map((e) => (
            <li key={e.id} className="py-2 flex flex-wrap justify-between gap-2">
              <span>
                {e.fundNameUr} · {e.description ?? e.category} · {e.date}
              </span>
              <span className="font-semibold">{formatRs(e.amountPaisa)}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Staff */}
      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">مسجد کا عملہ — امام / موذن / خادم</h2>
        <StaffForm />
        {staffList.length === 0 && <p className="text-stone-500 mt-4">ابھی کوئی عملہ درج نہیں ہے۔</p>}
        <ul className="mt-4 space-y-4">
          {staffList.map((s) => (
            <li key={s.id} className="border rounded-lg p-4">
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  <strong>{s.name}</strong> · {s.role === "imam" ? "امام" : s.role === "muazzin" ? "موذن" : "خادم"}
                </span>
                <span>تنخواہ: {formatRs(s.salaryPaisa)}/ماہ</span>
              </div>
              <p className="text-sm text-stone-500 mt-1">
                آج کی حاضری:{" "}
                {attendanceToday.find((a) => a.staffId === s.id)?.status === "present"
                  ? "حاضر"
                  : attendanceToday.find((a) => a.staffId === s.id)?.status === "absent"
                    ? "غیر حاضر"
                    : attendanceToday.find((a) => a.staffId === s.id)?.status === "leave"
                      ? "چھٹی"
                      : attendanceToday.find((a) => a.staffId === s.id)?.status === "half_day"
                        ? "آدھا دن"
                        : "ابھی نہیں لگی"}
              </p>
              <div className="mt-3 flex flex-wrap gap-4">
                <AttendanceForm staffId={s.id} staffName={s.name} />
                <SalaryForm staffId={s.id} staffName={s.name} baseSalaryRs={Math.floor(s.salaryPaisa / 100)} />
              </div>
            </li>
          ))}
        </ul>
        <p className="text-sm text-stone-500 mt-4">
          تنخواہ صرف <strong>مسجد عمومی</strong> فنڈ سے دی جاتی ہے — زکوٰۃ یا تعمیر کے فنڈ سے تنخواہ نہیں ہو سکتی۔
        </p>
      </section>

      <p className="text-sm text-stone-500">
        واٹس ایپ: رسید صرف ایک ٹیپ سے شیئر ہوتی ہے (wa.me) — ایپ خود کوئی پیغام نہیں بھیجتی۔
      </p>
    </div>
  );
}

function TimingsBoard({
  prayers,
  jumuahTime,
  jumuahKhateeb,
}: {
  prayers: { key: string; label: string; value: string | null }[];
  jumuahTime: string | null;
  jumuahKhateeb: string | null;
}) {
  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {prayers.map((p) => (
          <div key={p.key} className="border rounded-lg p-3 text-center">
            <p className="font-bold">{p.label}</p>
            <p className="text-lg mt-1" dir="ltr">
              {p.value ? p.value.slice(0, 5) : "—"}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-3">
        <strong>جمعہ:</strong> {jumuahTime ? jumuahTime.slice(0, 5) : "—"}
        {jumuahKhateeb ? ` · خطیب: ${jumuahKhateeb}` : ""}
      </p>
    </div>
  );
}
