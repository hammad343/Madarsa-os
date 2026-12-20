import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { apiError } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { FINANCE_ROLES } from "@/lib/ledger";
import { getDonorDetail } from "@/lib/donors";

/** GET /api/donors/[id] — donor detail: giving history + pledges + totals. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const { id } = await params;
    const donorId = Number(id);
    if (!Number.isInteger(donorId) || donorId <= 0) {
      return NextResponse.json({ error: "عطیہ دہندہ نہیں ملا۔" }, { status: 404 });
    }
    const branchId = await getActiveBranchId(getDb(), user);
    const detail = await getDonorDetail(getDb(), branchId, donorId);
    if (!detail) {
      return NextResponse.json({ error: "عطیہ دہندہ نہیں ملا۔" }, { status: 404 });
    }
    return NextResponse.json({ donor: detail });
  } catch (e) {
    return apiError(e);
  }
}
