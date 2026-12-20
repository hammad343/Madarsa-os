import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { getDb } from "@/db";
import { FINANCE_ROLES, listFunds } from "@/lib/ledger";
import { listDonors } from "@/lib/donors";
import { nextReceiptNumbers, SERIES_BY_FUND } from "@/lib/receipts";
import ReceiptForm from "./ReceiptForm";

export const dynamic = "force-dynamic";

/** New receipt — number is auto-allocated per branch+series. */
export default async function NewReceiptPage() {
  const user = await requireRole(...FINANCE_ROLES);
  const branchId = await getActiveBranchId(getDb(), user);
  const [funds, donors, nextNumbers] = await Promise.all([
    listFunds(getDb(), branchId),
    listDonors(getDb(), branchId),
    nextReceiptNumbers(getDb(), branchId),
  ]);
  return (
    <div className="max-w-2xl">
      <h1 className="text-3xl font-bold mb-1">نئی رسید</h1>
      <p className="text-stone-600 mb-6">
        رسید نمبر خود آ جائے گا — ہر فنڈ کی اپنی سیریز ہے (زکوٰۃ ZKT، صدقہ SDQ، فطرانہ FTR، تعمیرات TMR، عمومی GEN، مسجد MSJ)۔
      </p>
      <ReceiptForm
        funds={funds.map((f) => ({
          id: f.id,
          nameUr: f.nameUr,
          kind: f.kind,
          series: SERIES_BY_FUND[f.code as keyof typeof SERIES_BY_FUND],
          nextNumber: nextNumbers[SERIES_BY_FUND[f.code as keyof typeof SERIES_BY_FUND]],
        }))}
        donors={donors.map((d) => ({ id: d.id, name: d.name, phone: d.phone }))}
      />
    </div>
  );
}
