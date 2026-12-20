import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { attendance, staffAttendance } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { BRANCH_COOKIE, getBranchSettings, listBranches, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { formatRs } from "@/lib/format";
import { toHijriString } from "@/lib/madrasa-helpers";
import {
  getFundBalances,
  getNamazTimings,
  getRecentMadrasaReceipts,
  getRecentMasjidReceipts,
  getTodayMasjidAttendance,
  masjidAccessForRole,
  todayISODate,
} from "@/lib/masjid";
import { listNotices, NOTICE_AUDIENCE_LABELS_UR } from "@/lib/notices";
import { isSetupComplete } from "@/lib/setup";
import BranchSwitcher from "./(app)/branches/BranchSwitcher";

// Dashboard depends on the session + the database — never prerender it
// at build time (there is no DATABASE_URL then, and each deploy has its own).
export const dynamic = "force-dynamic";

/**
 * Dashboard (module E). Fund balances are shown PER FUND, madrasa and
 * masjid in separate sections — masjid money never appears in a madrasa
 * balance or total. Ustad sees timings + notices only: funds, receipts
 * and payroll figures are EMPTY for him (spec §7).
 */
export default async function HomePage() {
  if (!(await isSetupComplete())) redirect("/setup");
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const db = getDb();
  const cookieStore = await cookies();
  const [allBranches, branchId] = await Promise.all([
    listBranches(db),
    resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value)),
  ]);
  const access = masjidAccessForRole(user.role);
  const settingsRow = await getBranchSettings(db, branchId);
  const today = todayISODate();

  const roleUr: Record<string, string> = {
    muhtamim: "مہتمم",
    nazim: "ناظم",
    ustad: "استاد",
    accountant: "اکاؤنٹنٹ",
  };

  // Ustad: timings + notices only.
  if (!access.canSeeMoney) {
    const [timings, noticesList] = await Promise.all([
      getNamazTimings(db, branchId),
      listNotices(db, branchId),
    ]);
    return (
      <DashboardShell userName={user.name} roleUr={roleUr[user.role] ?? user.role} madrasaName={settingsRow?.madrasaName ?? "مدرسہ OS"} branches={allBranches} activeId={branchId} ustad>
        <section className="bg-white rounded-xl border p-5">
          <h2 className="text-xl font-bold mb-3">نماز کے اوقات</h2>
          <TimingsRow timings={timings} />
          <p className="text-sm text-stone-500 mt-3">استاد صرف نماز کے اوقات اور نوٹس دیکھ سکتا ہے۔</p>
        </section>
        <NoticesSection notices={noticesList} />
      </DashboardShell>
    );
  }

  const [madrasaBalances, masjidBalances, madrasaReceipts, masjidReceipts, noticesList, timings, masjidAttendanceToday] =
    await Promise.all([
      getFundBalances(db, branchId, "madrasa"),
      getFundBalances(db, branchId, "masjid"),
      getRecentMadrasaReceipts(db, branchId, 5),
      getRecentMasjidReceipts(db, branchId, 5),
      listNotices(db, branchId),
      getNamazTimings(db, branchId),
      getTodayMasjidAttendance(db, branchId, today),
    ]);

  // Today's student attendance snapshot (counts by status).
  const todayAttendance = await db
    .select({ status: attendance.status })
    .from(attendance)
    .where(and(eq(attendance.branchId, branchId), eq(attendance.date, today)));
  const counts = { present: 0, absent: 0, leave: 0, half_day: 0 };
  for (const row of todayAttendance) counts[row.status] = (counts[row.status] ?? 0) + 1;

  // Today's madrasa staff attendance snapshot.
  const staffToday = await db
    .select({ status: staffAttendance.status })
    .from(staffAttendance)
    .where(and(eq(staffAttendance.branchId, branchId), eq(staffAttendance.date, today)));
  const staffCounts = { present: 0, absent: 0, leave: 0, half_day: 0 };
  for (const row of staffToday) staffCounts[row.status] = (staffCounts[row.status] ?? 0) + 1;

  return (
    <DashboardShell userName={user.name} roleUr={roleUr[user.role] ?? user.role} madrasaName={settingsRow?.madrasaName ?? "مدرسہ OS"} branches={allBranches} activeId={branchId}>
      {/* Madrasa funds — separate balances, never mixed with masjid */}
      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">مدرسہ کے فنڈز</h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {madrasaBalances.map((b) => (
            <div key={b.fundId} className="border rounded-lg p-3">
              <p className="font-bold text-sm">{b.nameUr}</p>
              <p className="text-xl mt-1">{formatRs(b.closingPaisa)}</p>
              <p className="text-xs text-stone-500">
                آمد {formatRs(b.incomePaisa)} · خرچ {formatRs(b.expensePaisa)}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Masjid funds — own section, own totals */}
      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">
          مسجد کے فنڈز <span className="text-sm font-normal text-stone-500">(الگ حصہ — مدرسہ کے بیلنس میں شامل نہیں)</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {masjidBalances.map((b) => (
            <div key={b.fundId} className="border rounded-lg p-3">
              <p className="font-bold text-sm">{b.nameUr}</p>
              <p className="text-xl mt-1">{formatRs(b.closingPaisa)}</p>
              <p className="text-xs text-stone-500">
                آمد {formatRs(b.incomePaisa)} · خرچ {formatRs(b.expensePaisa)}
              </p>
            </div>
          ))}
        </div>
        <a href="/masjid" className="inline-block mt-3 text-teal-800 underline text-sm font-semibold">
          مسجد کا مکمل صفحہ ←
        </a>
      </section>

      {/* Today's attendance snapshot */}
      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">آج کی حاضری ({today} · {toHijriString(today)})</h2>
        <p>
          طلبہ: حاضر {counts.present} · غیر حاضر {counts.absent} · چھٹی {counts.leave} · آدھا دن {counts.half_day}
        </p>
        <p className="mt-1">
          عملہ: حاضر {staffCounts.present} · غیر حاضر {staffCounts.absent} · چھٹی {staffCounts.leave}
        </p>
        <p className="mt-1">
          مسجد عملہ: حاضر {masjidAttendanceToday.filter((a) => a.status === "present").length} · غیر حاضر{" "}
          {masjidAttendanceToday.filter((a) => a.status === "absent").length}
        </p>
      </section>

      {/* Recent receipts — madrasa and masjid listed separately */}
      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">تازہ رسیدیں</h2>
        <h3 className="font-semibold mb-1">مدرسہ</h3>
        <ul className="divide-y mb-3">
          {madrasaReceipts.length === 0 && <li className="py-1 text-stone-500 text-sm">ابھی کوئی رسید نہیں ہے۔</li>}
          {madrasaReceipts.map((r) => (
            <li key={r.id} className="py-1 flex justify-between text-sm">
              <span>
                {r.serial} · {r.donorName ?? "نامعلوم"} · {r.fundNameUr}
              </span>
              <span className="font-semibold">{formatRs(r.amountPaisa)}</span>
            </li>
          ))}
        </ul>
        <h3 className="font-semibold mb-1">مسجد (MSJ)</h3>
        <ul className="divide-y">
          {masjidReceipts.length === 0 && <li className="py-1 text-stone-500 text-sm">ابھی کوئی رسید نہیں ہے۔</li>}
          {masjidReceipts.map((r) => (
            <li key={r.id} className="py-1 flex justify-between text-sm">
              <span>
                {r.serial} · {r.donorName ?? "نامعلوم"} · {r.fundNameUr}
              </span>
              <span className="font-semibold">{formatRs(r.amountPaisa)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">نماز کے اوقات</h2>
        <TimingsRow timings={timings} />
      </section>

      <NoticesSection notices={noticesList} />
    </DashboardShell>
  );
}

function DashboardShell({
  children,
  userName,
  roleUr,
  madrasaName,
  branches,
  activeId,
  ustad,
}: {
  children: React.ReactNode;
  userName: string;
  roleUr: string;
  madrasaName: string;
  branches: { id: number; name: string }[];
  activeId: number;
  ustad?: boolean;
}) {
  return (
    <div className="min-h-screen">
      <header className="bg-teal-800 text-white sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3 justify-between">
          <nav className="flex flex-wrap gap-1" aria-label="اہم صفحات">
            <a href="/" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
              ڈیش بورڈ
            </a>
            <a href="/students" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
              طلبہ
            </a>
            <a href="/attendance" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
              حاضری
            </a>
            <a href="/hifz" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
              حفظ
            </a>
            {!ustad && (
              <>
                <a href="/fees" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                  فیس
                </a>
                <a href="/funds" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                  فنڈز
                </a>
                <a href="/funds/ledger" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                  لیجر
                </a>
                <a href="/receipts" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                  رسیدیں
                </a>
                <a href="/donors" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                  عطیہ دہندگان
                </a>
                <a href="/payroll" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                  تنخواہ
                </a>
                <a href="/hostel" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                  ہاسٹل
                </a>
                <a href="/wifaq" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                  وفاق
                </a>
                <a href="/reports" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                  رپورٹس
                </a>
              </>
            )}
            <a href="/masjid" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
              مسجد
            </a>
            <a href="/branches" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
              شاخیں
            </a>
            <a href="/notices" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
              نوٹس
            </a>
            {!ustad && (
              <a href="/settings" className="px-3 py-1.5 rounded-lg hover:bg-teal-700 text-sm font-semibold">
                ترتیبات
              </a>
            )}
          </nav>
          <div className="flex items-center gap-3">
            <BranchSwitcher branches={branches} activeId={activeId} disabled={ustad} />
            <form action="/api/auth/logout" method="post">
              <button type="submit" className="text-sm underline hover:text-teal-100">
                لاگ آؤٹ
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        <header>
          <h1 className="text-3xl font-bold">{madrasaName}</h1>
          <p className="text-stone-600 mt-1">
            خوش آمدید، {userName} ({roleUr})
          </p>
        </header>
        {children}
      </main>
    </div>
  );
}

function TimingsRow({
  timings,
}: {
  timings: {
    fajr: string | null;
    zuhr: string | null;
    asr: string | null;
    maghrib: string | null;
    isha: string | null;
    jumuahTime: string | null;
    jumuahKhateeb: string | null;
  } | null;
}) {
  if (!timings) return <p className="text-stone-500">آج کے اوقات ابھی درج نہیں ہوئے۔</p>;
  const items: [string, string | null][] = [
    ["فجر", timings.fajr],
    ["ظہر", timings.zuhr],
    ["عصر", timings.asr],
    ["مغرب", timings.maghrib],
    ["عشاء", timings.isha],
  ];
  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {items.map(([label, value]) => (
          <div key={label} className="border rounded-lg p-3 text-center">
            <p className="font-bold">{label}</p>
            <p className="text-lg mt-1" dir="ltr">
              {value ? value.slice(0, 5) : "—"}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm">
        <strong>جمعہ:</strong> {timings.jumuahTime ? timings.jumuahTime.slice(0, 5) : "—"}
        {timings.jumuahKhateeb ? ` · خطیب: ${timings.jumuahKhateeb}` : ""}
      </p>
    </div>
  );
}

function NoticesSection({
  notices,
}: {
  notices: { id: number; title: string; body: string; audience: string; postedAt: Date }[];
}) {
  return (
    <section className="bg-white rounded-xl border p-5">
      <h2 className="text-xl font-bold mb-3">نوٹس</h2>
      {notices.length === 0 && <p className="text-stone-500">ابھی کوئی نوٹس نہیں ہے۔</p>}
      <ul className="space-y-3">
        {notices.map((n) => (
          <li key={n.id} className="border rounded-lg p-3">
            <div className="flex flex-wrap justify-between gap-2">
              <strong>{n.title}</strong>
              <span className="text-xs text-stone-500">
                {NOTICE_AUDIENCE_LABELS_UR[n.audience as keyof typeof NOTICE_AUDIENCE_LABELS_UR] ?? n.audience}
              </span>
            </div>
            <p className="mt-1 text-sm whitespace-pre-wrap">{n.body}</p>
          </li>
        ))}
      </ul>
      <a href="/notices" className="inline-block mt-3 text-teal-800 underline text-sm font-semibold">
        تمام نوٹس دیکھیں ←
      </a>
    </section>
  );
}
