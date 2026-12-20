import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { apiError, monthYearFromSearchParams } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { FINANCE_ROLES } from "@/lib/ledger";
import {
  buildStatementText,
  donorStatementWhatsAppLink,
  getDonorMonthlyStatement,
} from "@/lib/donors";

/** GET /api/donors/[id]/statement?year&month — monthly statement + share text + wa.me link. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const { id } = await params;
    const donorId = Number(id);
    if (!Number.isInteger(donorId) || donorId <= 0) {
      return NextResponse.json({ error: "عطیہ دہندہ نہیں ملا۔" }, { status: 404 });
    }
    const { year, month } = monthYearFromSearchParams(new URL(req.url).searchParams);
    const branchId = await getActiveBranchId(getDb(), user);
    const statement = await getDonorMonthlyStatement(getDb(), branchId, donorId, year, month);
    if (!statement) {
      return NextResponse.json({ error: "عطیہ دہندہ نہیں ملا۔" }, { status: 404 });
    }
    return NextResponse.json({
      statement,
      text: buildStatementText(statement),
      whatsappLink: donorStatementWhatsAppLink(statement),
    });
  } catch (e) {
    return apiError(e);
  }
}
