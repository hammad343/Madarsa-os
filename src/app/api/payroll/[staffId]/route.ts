/**
 * /api/payroll/[staffId]
 * GET — one staff member: profile, this month's attendance counts,
 * advances, payroll row and payslip.
 * POST — { action: "compute", month, year, ... } computes + saves the
 * draft payroll; { action: "pay", payrollId, fundCode } pays it (ledger
 * expense from the chosen fund — zakat is rejected by fund-rules).
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError, monthYearFromSearchParams, parseJsonBody } from "@/lib/api-error";
import {
  computeAndSavePayroll,
  countStaffAttendance,
  getPayrollForMonth,
  getPayslip,
  getStaffAttendanceForMonth,
  getStaffById,
  listAdvances,
  openAdvanceTotal,
  paySalary,
} from "@/lib/payroll";
import { rsToPaisa } from "@/lib/format";
import type { FundCode } from "@/lib/fund-rules";

const FUND_CODES = ["zakat", "sadqa", "fitrana", "tameerat", "umoomi"] as const;

const computeSchema = z.object({
  action: z.literal("compute"),
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2100),
  advanceRecoverRs: z.number().int().min(0).optional(),
  otherDeductionRs: z.number().int().min(0).optional(),
});

const paySchema = z.object({
  action: z.literal("pay"),
  payrollId: z.number().int().positive(),
  fundCode: z.enum(FUND_CODES).optional(),
});

type Params = { params: Promise<{ staffId: string }> };

export async function GET(req: Request, { params }: Params) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const { staffId } = await params;
    const id = Number(staffId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "عملہ نہیں ملا۔" }, { status: 404 });
    }
    const { month, year } = monthYearFromSearchParams(new URL(req.url).searchParams);
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const member = await getStaffById(db, branchId, id);
    if (!member) return NextResponse.json({ error: "عملہ نہیں ملا۔" }, { status: 404 });
    const attRows = await getStaffAttendanceForMonth(db, branchId, id, month, year);
    const payrollRow = await getPayrollForMonth(db, branchId, id, month, year);
    const payslip = await getPayslip(db, branchId, id, month, year);
    const advances = await listAdvances(db, branchId, id);
    const openAdvancePaisa = await openAdvanceTotal(db, branchId, id);
    return NextResponse.json({
      staff: member,
      month,
      year,
      attendance: { rows: attRows, counts: countStaffAttendance(attRows) },
      payroll: payrollRow,
      payslip,
      advances,
      openAdvancePaisa,
    });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: Request, { params }: Params) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const { staffId } = await params;
    const id = Number(staffId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "عملہ نہیں ملا۔" }, { status: 404 });
    }
    const body = await parseJsonBody(req);
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const computed = computeSchema.safeParse(body);
    if (computed.success) {
      const row = await computeAndSavePayroll(db, branchId, {
        staffId: id,
        month: computed.data.month,
        year: computed.data.year,
        advanceRecoverPaisa:
          computed.data.advanceRecoverRs !== undefined ? rsToPaisa(computed.data.advanceRecoverRs) : undefined,
        otherDeductionPaisa:
          computed.data.otherDeductionRs !== undefined ? rsToPaisa(computed.data.otherDeductionRs) : undefined,
      });
      return NextResponse.json({ ok: true, payroll: row });
    }
    const paid = paySchema.safeParse(body);
    if (paid.success) {
      const result = await paySalary(db, branchId, {
        payrollId: paid.data.payrollId,
        fundCode: (paid.data.fundCode ?? "umoomi") as FundCode,
        userId: user.id,
      });
      return NextResponse.json({ ok: true, payroll: result.payroll, slipNo: result.slipNo });
    }
    return NextResponse.json({ error: "غلط درخواست۔" }, { status: 400 });
  } catch (e) {
    return apiError(e);
  }
}
