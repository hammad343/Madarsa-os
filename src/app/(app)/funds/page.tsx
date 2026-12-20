import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { getDb } from "@/db";
import { formatRs } from "@/lib/format";
import { FINANCE_ROLES, getFundBalances, listPendingTransfers, type FundBalance } from "@/lib/ledger";
import PendingTransfers from "./PendingTransfers";

export const dynamic = "force-dynamic";

/** Funds overview — 5 madrasa fund cards + 3 masjid fund cards (separate section, never mixed). */
export default async function FundsPage() {
  const user = await requireRole(...FINANCE_ROLES);
  const branchId = await getActiveBranchId(getDb(), user);
  const [balances, pending] = await Promise.all([
    getFundBalances(getDb(), branchId),
    listPendingTransfers(getDb(), branchId),
  ]);
  const madrasa = balances.filter((b) => b.kind === "madrasa");
  const masjid = balances.filter((b) => b.kind === "masjid");
  const canApprove = user.role === "nazim" || user.role === "muhtamim";

  return (
    <div className="space-y-6">
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold">فنڈز</h1>
          <p className="text-stone-600 mt-1">ہر فنڈ کا حساب الگ ہے — زکوٰۃ کا پیسہ کبھی عام خرچ میں نہیں ملتا۔</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Link href="/funds/new" className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-teal-800">
            نئی انٹری
          </Link>
          <Link href="/funds/transfer" className="bg-white border px-4 py-2 rounded-lg font-bold hover:bg-stone-50">
            منتقلی
          </Link>
          <Link href="/funds/ledger" className="bg-white border px-4 py-2 rounded-lg font-bold hover:bg-stone-50">
            لیجر دیکھیں
          </Link>
        </div>
      </header>

      {pending.length > 0 && (
        <PendingTransfers pending={pending} canApprove={canApprove} />
      )}

      <section>
        <h2 className="text-xl font-bold mb-3">مدرسہ فنڈز</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {madrasa.map((b) => (
            <FundCard key={b.fundId} balance={b} />
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-xl font-bold mb-3">مسجد فنڈز — الگ حساب</h2>
        <p className="text-sm text-stone-600 mb-3">
          مسجد کا پیسہ مدرسہ کے بیلنس میں کبھی شامل نہیں ہوتا — یہ صرف مسجد کے کاموں کے لیے ہے۔
        </p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {masjid.map((b) => (
            <FundCard key={b.fundId} balance={b} />
          ))}
        </div>
      </section>
    </div>
  );
}

function FundCard({ balance: b }: { balance: FundBalance }) {
  return (
    <div className="bg-white rounded-xl border p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xl font-bold">{b.nameUr}</h3>
        {b.isZakat && (
          <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-bold">زکوٰۃ — مقفل</span>
        )}
      </div>
      <p className="text-2xl font-bold mt-2">{formatRs(b.balancePaisa)}</p>
      <dl className="text-sm text-stone-600 mt-3 space-y-1">
        <div className="flex justify-between">
          <dt>ابتدائی بیلنس</dt>
          <dd>{formatRs(b.openingBalancePaisa)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>آمدنی</dt>
          <dd className="text-green-700">+{formatRs(b.incomePaisa)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>خرچ</dt>
          <dd className="text-red-700">−{formatRs(b.expensePaisa)}</dd>
        </div>
      </dl>
    </div>
  );
}
