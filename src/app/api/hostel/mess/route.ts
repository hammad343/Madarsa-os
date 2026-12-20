/**
 * GET /api/hostel/mess?month=&year= — mess expenses for the month.
 * POST /api/hostel/mess — record a mess expense. Fund-rules gate first:
 * a mixed-mustahiq mess from zakat is REJECTED (spec §4 #12).
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError, monthYearFromSearchParams, parseJsonBody } from "@/lib/api-error";
import { addMessExpense, listMessExpenses } from "@/lib/hostel";
import { rsToPaisa } from "@/lib/format";
import type { FundCode } from "@/lib/fund-rules";

const FUND_CODES = ["zakat", "sadqa", "fitrana", "tameerat", "umoomi"] as const;

const schema = z.object({
  fundCode: z.enum(FUND_CODES),
  category: z.enum(["rashan", "gas", "bijli", "cook", "other"]),
  amountRs: z.number().int().positive("رقم صفر سے زیادہ ہونی چاہیے۔"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ درست نہیں۔"),
  description: z.string().max(500).optional().nullable(),
  mixedMustahiq: z.boolean(),
});

export async function GET(req: Request) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const { month, year } = monthYearFromSearchParams(new URL(req.url).searchParams);
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const expenses = await listMessExpenses(db, branchId, month, year);
    return NextResponse.json({ expenses, month, year });
  } catch (e) {
    return apiError(e);
  }
}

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
    const { id } = await addMessExpense(db, branchId, {
      fundCode: parsed.data.fundCode as FundCode,
      category: parsed.data.category,
      amountPaisa: rsToPaisa(parsed.data.amountRs),
      date: parsed.data.date,
      description: parsed.data.description,
      mixedMustahiq: parsed.data.mixedMustahiq,
      userId: user.id,
    });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return apiError(e);
  }
}
