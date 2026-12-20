import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { getDb } from "@/db";
import { FINANCE_ROLES, listFunds } from "@/lib/ledger";
import TransferForm from "./TransferForm";

export const dynamic = "force-dynamic";

/** Fund transfer — Nazim approval required (Accountant requests stay pending). */
export default async function TransferPage() {
  const user = await requireRole(...FINANCE_ROLES);
  const branchId = await getActiveBranchId(getDb(), user);
  const funds = await listFunds(getDb(), branchId);
  return (
    <div className="max-w-2xl">
      <h1 className="text-3xl font-bold mb-1">فنڈ منتقلی</h1>
      <p className="text-stone-600 mb-6">
        ایک فنڈ سے دوسرے فنڈ میں رقم منتقل کریں۔ زکوٰۃ سے کوئی منتقلی نہیں ہو سکتی، اور مدرسہ و مسجد کے فنڈز کبھی آپس میں نہیں ملتے۔
        {user.role === "accountant"
          ? " آپ کی منتقلی ناظم کی منظوری تک زیر التوا رہے گی۔"
          : " آپ کی منتقلی فوراً منظور ہو جائے گی۔"}
      </p>
      <TransferForm funds={funds.map((f) => ({ id: f.id, nameUr: f.nameUr, kind: f.kind, isZakat: f.isZakat }))} />
    </div>
  );
}
