import { requireRole } from "@/lib/auth";
import { FINANCE_ROLES } from "@/lib/ledger";
import DonorForm from "./DonorForm";

export const dynamic = "force-dynamic";

/** New donor. */
export default async function NewDonorPage() {
  await requireRole(...FINANCE_ROLES);
  return (
    <div className="max-w-2xl">
      <h1 className="text-3xl font-bold mb-1">نیا عطیہ دہندہ</h1>
      <p className="text-stone-600 mb-6">فون نمبر واٹس ایپ رسید اور ماہانہ بیان شیئر کرنے کے لیے چاہیے۔</p>
      <DonorForm />
    </div>
  );
}
