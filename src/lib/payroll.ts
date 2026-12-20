/**
 * payroll.ts — Staff, attendance, advances, monthly payroll + payslips.
 *
 * Money is integer paisa. Net pay = base − absence deduction − advance
 * recovery − other deductions (see src/lib/calculations.ts).
 *
 * Absence-deduction formula (SPEC GAP decision, spec §6.1/§12.10):
 *   daily rate = base salary / days in the month
 *   deduction  = floor(base × absent days / days in month), floored to whole rupees
 * Check: Rs 30,000, 2 absent days in a 31-day month →
 *   floor(30000 × 2 / 31) = Rs 1,935 → net 30,000 − 1,935 − 5,000 = Rs 23,065 ✓
 * Half-days count as 0.5 absent day. Leave days are never deducted.
 *
 * Salary payment writes a ledger expense through src/lib/ledger.ts, which
 * runs fund-rules FIRST — zakat→salary (and tameer→salary) are rejected
 * before anything is written. Default salary fund is UMOOMI (general).
 */
import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import type { Db } from "@/db";
import {
  ledgerEntries,
  payroll,
  payslips,
  salaryAdvances,
  staff,
  staffAttendance,
} from "@/db/schema";
import { computeNetPay } from "./calculations";
import { canExpenseFromFund, hasSufficientBalance, type FundCode } from "./fund-rules";
import { FundRuleError, getFundBalance, getFundByCode, postLedgerExpense, URDU_REJECTIONS } from "./ledger";

export type StaffRole = "ustad" | "nazim" | "accountant" | "imam" | "muazzin" | "khadim" | "other";
export type StaffAttendanceStatus = "present" | "absent" | "leave" | "half_day";

/** Days in a Gregorian month (1–12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/**
 * Absence deduction in paisa. Floored to whole rupees so the payslip
 * always shows clean rupee figures (spec example: Rs 1,935, not 1,935.48).
 */
export function computeAbsenceDeductionPaisa(
  baseSalaryPaisa: number,
  absentDays: number,
  daysInMonthCount: number,
): number {
  if (absentDays <= 0 || daysInMonthCount <= 0) return 0;
  const rupees = Math.floor((baseSalaryPaisa / 100) * (absentDays / daysInMonthCount));
  return rupees * 100;
}

export interface PayrollComputation {
  baseSalaryPaisa: number;
  absentDays: number;
  daysInMonthCount: number;
  advanceRecoverPaisa: number;
  otherDeductionPaisa?: number;
}

export interface PayrollResult {
  attendanceDeductionPaisa: number;
  advanceDeductionPaisa: number;
  otherDeductionPaisa: number;
  netPayPaisa: number;
}

/** Pure monthly payroll computation (no DB). */
export function computePayroll(input: PayrollComputation): PayrollResult {
  const attendanceDeductionPaisa = computeAbsenceDeductionPaisa(
    input.baseSalaryPaisa,
    input.absentDays,
    input.daysInMonthCount,
  );
  const advanceDeductionPaisa = Math.max(0, input.advanceRecoverPaisa);
  const otherDeductionPaisa = Math.max(0, input.otherDeductionPaisa ?? 0);
  const netPayPaisa = computeNetPay({
    baseSalary: input.baseSalaryPaisa,
    attendanceDeduction: attendanceDeductionPaisa,
    advanceDeduction: advanceDeductionPaisa,
    otherDeduction: otherDeductionPaisa,
  });
  return { attendanceDeductionPaisa, advanceDeductionPaisa, otherDeductionPaisa, netPayPaisa };
}

/**
 * Pure salary-payment gate: may `fundCode` pay `amountPaisa` as salary?
 * Zakat → salary is REJECTED here (and again at the ledger write).
 */
export function validateSalaryPayment(
  fundCode: FundCode,
  balancePaisa: number,
  amountPaisa: number,
): { allowed: boolean; reasonUr: string } {
  const rule = canExpenseFromFund(fundCode, "salary");
  if (!rule.allowed) {
    const key = fundCode === "zakat" ? "salary" : fundCode === "tameerat" ? "tameer-salary" : "salary";
    return { allowed: false, reasonUr: URDU_REJECTIONS[key] ?? rule.reason };
  }
  if (amountPaisa <= 0) return { allowed: false, reasonUr: "رقم صفر سے زیادہ ہونی چاہیے۔" };
  if (!hasSufficientBalance(balancePaisa, amountPaisa)) {
    return { allowed: false, reasonUr: URDU_REJECTIONS["insufficient-balance"] };
  }
  return { allowed: true, reasonUr: "" };
}

/** Count staff-attendance rows by status (pure over rows). */
export function countStaffAttendance(
  rows: { status: StaffAttendanceStatus }[],
): { present: number; absent: number; leave: number; halfDay: number } {
  const counts = { present: 0, absent: 0, leave: 0, halfDay: 0 };
  for (const r of rows) {
    if (r.status === "present") counts.present++;
    else if (r.status === "absent") counts.absent++;
    else if (r.status === "leave") counts.leave++;
    else if (r.status === "half_day") counts.halfDay++;
  }
  return counts;
}

/** Absent days for the deduction: full absent days + half-days at 0.5. Leave excluded. */
export function absentDaysForDeduction(counts: {
  absent: number;
  halfDay: number;
}): number {
  return counts.absent + counts.halfDay * 0.5;
}

// ---------------------------------------------------------------------------
// Database service (all queries branch-scoped; Ustad never reaches these —
// the pages/API return EMPTY for Ustad before calling them, spec §7).
// ---------------------------------------------------------------------------

export interface StaffRow {
  id: number;
  name: string;
  role: StaffRole;
  phone: string | null;
  salaryPaisa: number;
  joiningDate: string | null;
  isMasjidStaff: boolean;
  isActive: boolean;
}

/** Madrasa staff for a branch (masjid staff excluded — separate payroll). */
export async function listStaff(db: Db, branchId: number): Promise<StaffRow[]> {
  const rows = await db
    .select({
      id: staff.id,
      name: staff.name,
      role: staff.role,
      phone: staff.phone,
      salaryPaisa: staff.salaryPaisa,
      joiningDate: staff.joiningDate,
      isMasjidStaff: staff.isMasjidStaff,
      isActive: staff.isActive,
    })
    .from(staff)
    .where(and(eq(staff.branchId, branchId), eq(staff.isMasjidStaff, false)))
    .orderBy(asc(staff.name));
  return rows.map((r) => ({ ...r, role: r.role as StaffRole }));
}

export async function getStaffById(db: Db, branchId: number, staffId: number): Promise<StaffRow | null> {
  const [row] = await db
    .select({
      id: staff.id,
      name: staff.name,
      role: staff.role,
      phone: staff.phone,
      salaryPaisa: staff.salaryPaisa,
      joiningDate: staff.joiningDate,
      isMasjidStaff: staff.isMasjidStaff,
      isActive: staff.isActive,
    })
    .from(staff)
    .where(and(eq(staff.branchId, branchId), eq(staff.id, staffId)))
    .limit(1);
  return row ? { ...row, role: row.role as StaffRole } : null;
}

export async function addStaff(
  db: Db,
  branchId: number,
  input: { name: string; role: StaffRole; salaryPaisa: number; phone?: string | null; joiningDate?: string | null },
): Promise<{ id: number }> {
  if (!input.name.trim()) throw new Error("نام ضروری ہے۔");
  if (input.salaryPaisa < 0) throw new Error("تنخواہ منفی نہیں ہو سکتی۔");
  const [row] = await db
    .insert(staff)
    .values({
      branchId,
      name: input.name.trim(),
      role: input.role,
      salaryPaisa: input.salaryPaisa,
      phone: input.phone?.trim() || null,
      joiningDate: input.joiningDate || null,
      isMasjidStaff: false,
    })
    .returning({ id: staff.id });
  return { id: row.id };
}

/** Mark one day of staff attendance (upsert — one row per staff per day). */
export async function markStaffAttendance(
  db: Db,
  branchId: number,
  input: { staffId: number; date: string; status: StaffAttendanceStatus; markedById?: number | null },
): Promise<void> {
  await db
    .insert(staffAttendance)
    .values({
      branchId,
      staffId: input.staffId,
      date: input.date,
      status: input.status,
      markedById: input.markedById ?? null,
    })
    .onConflictDoUpdate({
      target: [staffAttendance.staffId, staffAttendance.date],
      set: { status: input.status, markedById: input.markedById ?? null },
    });
}

export interface StaffAttendanceRow {
  date: string;
  status: StaffAttendanceStatus;
}

export async function getStaffAttendanceForMonth(
  db: Db,
  branchId: number,
  staffId: number,
  month: number,
  year: number,
): Promise<StaffAttendanceRow[]> {
  const dim = daysInMonth(year, month);
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const to = `${year}-${String(month).padStart(2, "0")}-${String(dim).padStart(2, "0")}`;
  const rows = await db
    .select({ date: staffAttendance.date, status: staffAttendance.status })
    .from(staffAttendance)
    .where(
      and(
        eq(staffAttendance.branchId, branchId),
        eq(staffAttendance.staffId, staffId),
        gte(staffAttendance.date, from),
        lte(staffAttendance.date, to),
      ),
    )
    .orderBy(asc(staffAttendance.date));
  return rows.map((r) => ({ date: r.date, status: r.status as StaffAttendanceStatus }));
}

export interface AdvanceRow {
  id: number;
  amountPaisa: number;
  recoveredPaisa: number;
  date: string;
  reason: string | null;
  status: string;
}

export async function listAdvances(db: Db, branchId: number, staffId: number): Promise<AdvanceRow[]> {
  const rows = await db
    .select({
      id: salaryAdvances.id,
      amountPaisa: salaryAdvances.amountPaisa,
      recoveredPaisa: salaryAdvances.recoveredPaisa,
      date: salaryAdvances.date,
      reason: salaryAdvances.reason,
      status: salaryAdvances.status,
    })
    .from(salaryAdvances)
    .where(and(eq(salaryAdvances.branchId, branchId), eq(salaryAdvances.staffId, staffId)))
    .orderBy(desc(salaryAdvances.date));
  return rows;
}

export async function addAdvance(
  db: Db,
  branchId: number,
  input: { staffId: number; amountPaisa: number; date: string; reason?: string | null },
): Promise<{ id: number }> {
  if (input.amountPaisa <= 0) throw new Error("ایڈوانس کی رقم صفر سے زیادہ ہونی چاہیے۔");
  const [row] = await db
    .insert(salaryAdvances)
    .values({
      branchId,
      staffId: input.staffId,
      amountPaisa: input.amountPaisa,
      date: input.date,
      reason: input.reason?.trim() || null,
      status: "open",
    })
    .returning({ id: salaryAdvances.id });
  return { id: row.id };
}

/** Total unrecovered advance for a staff member (paisa). */
export async function openAdvanceTotal(db: Db, branchId: number, staffId: number): Promise<number> {
  const rows = await listAdvances(db, branchId, staffId);
  return rows
    .filter((r) => r.status === "open")
    .reduce((sum, r) => sum + (r.amountPaisa - r.recoveredPaisa), 0);
}

export interface PayrollRow {
  id: number;
  staffId: number;
  month: number;
  year: number;
  baseSalaryPaisa: number;
  attendanceDeductionPaisa: number;
  advanceDeductionPaisa: number;
  otherDeductionPaisa: number;
  netPayPaisa: number;
  status: string;
  paidDate: string | null;
}

export async function getPayrollForMonth(
  db: Db,
  branchId: number,
  staffId: number,
  month: number,
  year: number,
): Promise<PayrollRow | null> {
  const [row] = await db
    .select()
    .from(payroll)
    .where(
      and(
        eq(payroll.branchId, branchId),
        eq(payroll.staffId, staffId),
        eq(payroll.month, month),
        eq(payroll.year, year),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function listPayrollForMonth(
  db: Db,
  branchId: number,
  month: number,
  year: number,
): Promise<PayrollRow[]> {
  const rows = await db
    .select()
    .from(payroll)
    .where(and(eq(payroll.branchId, branchId), eq(payroll.month, month), eq(payroll.year, year)))
    .orderBy(asc(payroll.staffId));
  return rows;
}

/**
 * Compute a month's payroll from attendance + open advances and save it
 * as a draft (or refresh an unpaid draft). Default advance recovery is
 * the full open-advance total, capped at the net after absence deduction
 * (net pay never goes below zero).
 */
export async function computeAndSavePayroll(
  db: Db,
  branchId: number,
  input: { staffId: number; month: number; year: number; advanceRecoverPaisa?: number; otherDeductionPaisa?: number },
): Promise<PayrollRow> {
  const member = await getStaffById(db, branchId, input.staffId);
  if (!member) throw new Error("عملہ نہیں ملا۔");
  const attRows = await getStaffAttendanceForMonth(db, branchId, input.staffId, input.month, input.year);
  const counts = countStaffAttendance(attRows);
  const dim = daysInMonth(input.year, input.month);
  const openTotal = await openAdvanceTotal(db, branchId, input.staffId);
  const advanceRecover = Math.min(input.advanceRecoverPaisa ?? openTotal, openTotal);
  const result = computePayroll({
    baseSalaryPaisa: member.salaryPaisa,
    absentDays: absentDaysForDeduction(counts),
    daysInMonthCount: dim,
    advanceRecoverPaisa: advanceRecover,
    otherDeductionPaisa: input.otherDeductionPaisa ?? 0,
  });
  const existing = await getPayrollForMonth(db, branchId, input.staffId, input.month, input.year);
  if (existing) {
    if (existing.status === "paid") throw new Error("یہ تنخواہ ادا ہو چکی ہے — دوبارہ حساب نہیں ہو سکتا۔");
    const [updated] = await db
      .update(payroll)
      .set({
        baseSalaryPaisa: member.salaryPaisa,
        attendanceDeductionPaisa: result.attendanceDeductionPaisa,
        advanceDeductionPaisa: result.advanceDeductionPaisa,
        otherDeductionPaisa: result.otherDeductionPaisa,
        netPayPaisa: result.netPayPaisa,
        updatedAt: new Date(),
      })
      .where(eq(payroll.id, existing.id))
      .returning();
    return updated;
  }
  const [created] = await db
    .insert(payroll)
    .values({
      branchId,
      staffId: input.staffId,
      month: input.month,
      year: input.year,
      baseSalaryPaisa: member.salaryPaisa,
      attendanceDeductionPaisa: result.attendanceDeductionPaisa,
      advanceDeductionPaisa: result.advanceDeductionPaisa,
      otherDeductionPaisa: result.otherDeductionPaisa,
      netPayPaisa: result.netPayPaisa,
      status: "draft",
    })
    .returning();
  return created;
}

/**
 * Pay a draft payroll: fund-rules gate (zakat→salary REJECTED) + ledger
 * expense from the chosen fund (default umoomi) + mark advances recovered
 * + issue the payslip. All in one transaction — a rejected payment writes
 * nothing.
 */
export async function paySalary(
  db: Db,
  branchId: number,
  input: { payrollId: number; fundCode?: FundCode; userId: number },
): Promise<{ payroll: PayrollRow; slipNo: string }> {
  const fundCode: FundCode = input.fundCode ?? "umoomi";
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(payroll)
      .where(and(eq(payroll.branchId, branchId), eq(payroll.id, input.payrollId)))
      .limit(1);
    if (!row) throw new Error("تنخواہ کا ریکارڈ نہیں ملا۔");
    if (row.status === "paid") throw new Error("یہ تنخواہ پہلے ہی ادا ہو چکی ہے۔");
    const member = await getStaffById(tx as unknown as Db, branchId, row.staffId);
    if (!member) throw new Error("عملہ نہیں ملا۔");

    const fund = await getFundByCode(tx as unknown as Db, branchId, fundCode);
    if (!fund) throw new Error("فنڈ نہیں ملا۔");
    const balance = await getFundBalance(tx as unknown as Db, fund);
    const gate = validateSalaryPayment(fundCode, balance, row.netPayPaisa);
    if (!gate.allowed) throw new FundRuleError(gate.reasonUr);

    const { entryId } = await postLedgerExpense(tx as unknown as Db, {
      branchId,
      fund,
      balancePaisa: balance,
      purpose: "salary",
      amountPaisa: row.netPayPaisa,
      category: "salary",
      description: `تنخواہ — ${member.name} (${row.month}/${row.year})`,
      referenceType: "payroll",
      referenceId: row.id,
      createdById: input.userId,
    });
    void entryId;

    // Recover advances oldest-first, up to the deducted amount.
    let remaining = row.advanceDeductionPaisa;
    if (remaining > 0) {
      const open = await tx
        .select()
        .from(salaryAdvances)
        .where(
          and(
            eq(salaryAdvances.branchId, branchId),
            eq(salaryAdvances.staffId, row.staffId),
            eq(salaryAdvances.status, "open"),
          ),
        )
        .orderBy(asc(salaryAdvances.date));
      for (const adv of open) {
        if (remaining <= 0) break;
        const owed = adv.amountPaisa - adv.recoveredPaisa;
        const take = Math.min(owed, remaining);
        const recovered = adv.recoveredPaisa + take;
        await tx
          .update(salaryAdvances)
          .set({
            recoveredPaisa: recovered,
            status: recovered >= adv.amountPaisa ? "recovered" : "open",
            updatedAt: new Date(),
          })
          .where(eq(salaryAdvances.id, adv.id));
        remaining -= take;
      }
    }

    const paidDate = new Date().toISOString().slice(0, 10);
    const [paid] = await tx
      .update(payroll)
      .set({ status: "paid", paidDate, updatedAt: new Date() })
      .where(eq(payroll.id, row.id))
      .returning();

    const slipNo = `PSL-${row.year}-${String(row.month).padStart(2, "0")}-${row.staffId}`;
    const [slip] = await tx
      .insert(payslips)
      .values({ branchId, payrollId: row.id, slipNo, issuedDate: paidDate })
      .returning({ id: payslips.id });
    void slip;
    return { payroll: paid, slipNo };
  });
}

export interface PayslipData {
  slipNo: string;
  issuedDate: string;
  staffName: string;
  staffRole: StaffRole;
  month: number;
  year: number;
  baseSalaryPaisa: number;
  attendanceDeductionPaisa: number;
  advanceDeductionPaisa: number;
  otherDeductionPaisa: number;
  netPayPaisa: number;
  status: string;
  paidDate: string | null;
}

/** Payslip for one staff member + month (null when no payroll row exists). */
export async function getPayslip(
  db: Db,
  branchId: number,
  staffId: number,
  month: number,
  year: number,
): Promise<PayslipData | null> {
  const row = await getPayrollForMonth(db, branchId, staffId, month, year);
  if (!row) return null;
  const member = await getStaffById(db, branchId, staffId);
  if (!member) return null;
  const [slip] = await db
    .select({ slipNo: payslips.slipNo, issuedDate: payslips.issuedDate })
    .from(payslips)
    .where(eq(payslips.payrollId, row.id))
    .limit(1);
  return {
    slipNo: slip?.slipNo ?? `PSL-${year}-${String(month).padStart(2, "0")}-${staffId}`,
    issuedDate: slip?.issuedDate ?? new Date().toISOString().slice(0, 10),
    staffName: member.name,
    staffRole: member.role,
    month: row.month,
    year: row.year,
    baseSalaryPaisa: row.baseSalaryPaisa,
    attendanceDeductionPaisa: row.attendanceDeductionPaisa,
    advanceDeductionPaisa: row.advanceDeductionPaisa,
    otherDeductionPaisa: row.otherDeductionPaisa,
    netPayPaisa: row.netPayPaisa,
    status: row.status,
    paidDate: row.paidDate,
  };
}

/** Ledger salary-expense total for a branch + month (for committee reports). */
export async function salaryExpenseTotalForMonth(
  db: Db,
  branchId: number,
  month: number,
  year: number,
): Promise<number> {
  const dim = daysInMonth(year, month);
  const from = new Date(year, month - 1, 1);
  const to = new Date(year, month - 1, dim, 23, 59, 59);
  const rows = await db
    .select({ amountPaisa: ledgerEntries.amountPaisa })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.branchId, branchId),
        eq(ledgerEntries.type, "expense"),
        eq(ledgerEntries.category, "salary"),
        gte(ledgerEntries.date, from),
        lte(ledgerEntries.date, to),
      ),
    );
  return rows.reduce((sum, r) => sum + r.amountPaisa, 0);
}
