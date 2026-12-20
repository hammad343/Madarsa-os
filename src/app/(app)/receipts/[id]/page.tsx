import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { getDb } from "@/db";
import { formatDateUr, formatRs } from "@/lib/format";
import { FINANCE_ROLES } from "@/lib/ledger";
import { buildReceiptText, getDonorPhone, getReceiptDetail, whatsAppLink } from "@/lib/receipts";
import ReceiptActions from "./ReceiptActions";

export const dynamic = "force-dynamic";

const PAYMENT_LABEL: Record<string, string> = {
  cash: "نقد",
  jazzcash: "جاز کیش",
  easypaisa: "ایزی پیسہ",
  bank: "بینک",
};

/** Receipt view / print — with one-tap WhatsApp share (no auto-send). */
export default async function ReceiptDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole(...FINANCE_ROLES);
  const branchId = await getActiveBranchId(getDb(), user);
  const { id } = await params;
  const receiptId = Number(id);
  if (!Number.isInteger(receiptId) || receiptId <= 0) notFound();
  const receipt = await getReceiptDetail(getDb(), branchId, receiptId);
  if (!receipt) notFound();
  const phone = await getDonorPhone(getDb(), branchId, receipt.donorId);
  const text = buildReceiptText({
    madrasaName: receipt.madrasaName,
    serial: receipt.serial,
    receivedDate: receipt.receivedDate,
    hijriDate: receipt.hijriDate,
    donorName: receipt.donorName,
    fundNameUr: receipt.fundNameUr,
    amountPaisa: receipt.amountPaisa,
  });
  const waLink = whatsAppLink(phone, text);

  return (
    <div className="max-w-2xl space-y-6">
      <style>{`@media print { .no-print { display: none !important; } body { background: white; } }`}</style>
      <div className="no-print">
        <Link href="/receipts" className="text-teal-800 hover:underline">
          ← تمام رسیدیں
        </Link>
      </div>

      <div className="bg-white rounded-xl border p-6">
        <header className="text-center border-b pb-4 mb-4">
          <h1 className="text-2xl font-bold">{receipt.madrasaName}</h1>
          <p className="text-stone-600">عطیہ کی رسید</p>
        </header>
        <dl className="space-y-2">
          <div className="flex justify-between">
            <dt className="text-stone-600">رسید نمبر</dt>
            <dd className="font-bold">{receipt.serial}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-600">تاریخ</dt>
            <dd>
              {formatDateUr(receipt.receivedDate.toISOString().slice(0, 10))}
              {receipt.hijriDate && <span className="text-stone-500"> ({receipt.hijriDate})</span>}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-600">عطیہ دہندہ</dt>
            <dd className="font-bold">{receipt.donorName ?? "نامعلوم"}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-600">فنڈ</dt>
            <dd>{receipt.fundNameUr}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-stone-600">ادائیگی</dt>
            <dd>{PAYMENT_LABEL[receipt.paymentMethod] ?? receipt.paymentMethod}</dd>
          </div>
          <div className="flex justify-between text-xl border-t pt-3">
            <dt className="font-bold">رقم</dt>
            <dd className="font-bold">{formatRs(receipt.amountPaisa)}</dd>
          </div>
          {receipt.remarks && (
            <div className="flex justify-between">
              <dt className="text-stone-600">نوٹ</dt>
              <dd>{receipt.remarks}</dd>
            </div>
          )}
        </dl>
        <p className="text-center text-stone-600 mt-6">جزاک اللہ خیراً — آپ کا عطیہ موصول ہوا۔</p>
      </div>

      <ReceiptActions receiptId={receipt.id} waLink={waLink} alreadyShared={receipt.whatsappSent} />
    </div>
  );
}
