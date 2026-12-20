import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { apiError } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { FINANCE_ROLES } from "@/lib/ledger";
import { markReceiptShared } from "@/lib/receipts";

/** POST /api/receipts/[id]/share — record that the receipt was shared on WhatsApp (tap only, no auto-send). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const { id } = await params;
    const receiptId = Number(id);
    if (!Number.isInteger(receiptId) || receiptId <= 0) {
      return NextResponse.json({ error: "رسید نہیں ملی۔" }, { status: 404 });
    }
    const branchId = await getActiveBranchId(getDb(), user);
    await markReceiptShared(getDb(), { ...user, branchId }, receiptId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
