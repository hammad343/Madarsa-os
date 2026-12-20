import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { apiError } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { FINANCE_ROLES } from "@/lib/ledger";
import { buildReceiptText, getDonorPhone, getReceiptDetail, whatsAppLink } from "@/lib/receipts";

/** GET /api/receipts/[id] — receipt detail + one-tap WhatsApp share link (when the donor has a phone). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const { id } = await params;
    const receiptId = Number(id);
    if (!Number.isInteger(receiptId) || receiptId <= 0) {
      return NextResponse.json({ error: "رسید نہیں ملی۔" }, { status: 404 });
    }
    const branchId = await getActiveBranchId(getDb(), user);
    const receipt = await getReceiptDetail(getDb(), branchId, receiptId);
    if (!receipt) {
      return NextResponse.json({ error: "رسید نہیں ملی۔" }, { status: 404 });
    }
    const phone = await getDonorPhone(getDb(), branchId, receipt.donorId);
    const whatsappLink = whatsAppLink(
      phone,
      buildReceiptText({
        madrasaName: receipt.madrasaName,
        serial: receipt.serial,
        receivedDate: receipt.receivedDate,
        hijriDate: receipt.hijriDate,
        donorName: receipt.donorName,
        fundNameUr: receipt.fundNameUr,
        amountPaisa: receipt.amountPaisa,
      }),
    );
    return NextResponse.json({ receipt, whatsappLink });
  } catch (e) {
    return apiError(e);
  }
}
