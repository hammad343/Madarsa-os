import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { apiError } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { FINANCE_ROLES, getFundBalances } from "@/lib/ledger";

/** GET /api/funds — per-fund balances (madrasa + masjid, rendered separately by the UI). */
export async function GET() {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const branchId = await getActiveBranchId(getDb(), user);
    const funds = await getFundBalances(getDb(), branchId);
    return NextResponse.json({ funds });
  } catch (e) {
    return apiError(e);
  }
}
