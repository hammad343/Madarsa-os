import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { getDb } from "@/db";
import { FINANCE_ROLES, listFunds } from "@/lib/ledger";
import EntryForm from "./EntryForm";

export const dynamic = "force-dynamic";

/** New ledger entry — income or expense. Zakat lock is enforced server-side. */
export default async function NewEntryPage() {
  const user = await requireRole(...FINANCE_ROLES);
  const branchId = await getActiveBranchId(getDb(), user);
  const funds = await listFunds(getDb(), branchId);
  return (
    <div className="max-w-2xl">
      <h1 className="text-3xl font-bold mb-1">نئی انٹری</h1>
      <p className="text-stone-600 mb-6">
        آمدنی یا خرچ درج کریں۔ زکوٰۃ کا خرچ صرف مستحق طلبہ کی مدد، کھانا یا فیس چھوٹ پر ہو سکتا ہے — باقی سب سرور پر روک دیا جاتا ہے۔
      </p>
      <EntryForm funds={funds.map((f) => ({ id: f.id, nameUr: f.nameUr, kind: f.kind, isZakat: f.isZakat }))} />
    </div>
  );
}
