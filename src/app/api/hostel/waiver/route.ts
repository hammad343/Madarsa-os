/**
 * POST /api/hostel/waiver — waive a hostel boarding bill from a fund.
 * Zakat + ghair-mustahiq is REJECTED (spec §4 #11); mustahiq from zakat
 * is allowed and reduces the zakat balance.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { applyHostelWaiver } from "@/lib/hostel";
import type { FundCode } from "@/lib/fund-rules";

const FUND_CODES = ["zakat", "sadqa", "fitrana", "tameerat", "umoomi"] as const;

const schema = z.object({
  billId: z.number().int().positive(),
  fundCode: z.enum(FUND_CODES),
});

export async function POST(req: Request) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const body = await parseJsonBody(req);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "غلط ڈیٹا۔" }, { status: 400 });
    }
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const result = await applyHostelWaiver(db, branchId, {
      billId: parsed.data.billId,
      fundCode: parsed.data.fundCode as FundCode,
      userId: user.id,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
