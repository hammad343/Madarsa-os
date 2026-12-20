/**
 * hostel.ts — Hostel rooms, assignments, boarding charges, mess expenses.
 *
 * Boarding charge (SPEC GAP decision, spec §2.11/§3.17): the schema has no
 * charge column on hostel_assignments, so the monthly boarding charge is
 * persisted as a fee bill under a per-branch "ہاسٹل بورڈنگ" fee head
 * (fee_heads / fee_bills — shared schema, no schema change). A waiver on
 * that bill writes a zakat ledger expense (mustahiq only).
 *
 * Zakat rules (spec §4 #11–12), enforced through fund-rules.ts:
 *  - Hostel waiver from zakat: ONLY for mustahiq students. Ghair-mustahiq → REJECT.
 *  - Mess expense from zakat: ONLY when the mess is mustahiq-only.
 *    Mixed-mustahiq mess from zakat → REJECT.
 */
import { and, asc, desc, eq, gte, isNull, lte } from "drizzle-orm";
import type { Db } from "@/db";
import {
  feeBills,
  feeHeads,
  funds,
  hostelAssignments,
  hostelRooms,
  ledgerEntries,
  messExpenses,
  students,
} from "@/db/schema";
import { canExpenseFromFund, hasSufficientBalance, type FundCode } from "./fund-rules";
import { FundRuleError, getFundBalance, getFundByCode, postLedgerExpense, URDU_REJECTIONS } from "./ledger";
import { daysInMonth } from "./payroll";

export const HOSTEL_FEE_HEAD_NAME = "ہاسٹل بورڈنگ";

export type MessCategory = "rashan" | "gas" | "bijli" | "cook" | "other";

/**
 * Pure hostel-waiver gate. Zakat may waive boarding ONLY for mustahiq
 * students; a ghair-mustahiq waiver from zakat is rejected.
 */
export function validateHostelWaiver(
  fundCode: FundCode,
  isMustahiq: boolean,
  balancePaisa: number,
  amountPaisa: number,
): { allowed: boolean; reasonUr: string } {
  if (fundCode === "zakat" && !isMustahiq) {
    return {
      allowed: false,
      reasonUr: "زکوٰۃ سے صرف مستحق طالب علم کا ہاسٹل چھوٹ ہو سکتا ہے — غیر مستحق کا چھوٹ زکوٰۃ سے منع ہے۔",
    };
  }
  const rule = canExpenseFromFund(fundCode, "student-welfare");
  if (!rule.allowed) return { allowed: false, reasonUr: rule.reason };
  if (amountPaisa <= 0) return { allowed: false, reasonUr: "رقم صفر سے زیادہ ہونی چاہیے۔" };
  if (!hasSufficientBalance(balancePaisa, amountPaisa)) {
    return { allowed: false, reasonUr: URDU_REJECTIONS["insufficient-balance"] };
  }
  return { allowed: true, reasonUr: "" };
}

/**
 * Pure mess-expense gate. A mixed mess (mustahiq + ghair-mustahiq eating
 * together) may NEVER be paid from zakat; a mustahiq-only mess may.
 */
export function validateMessExpense(
  fundCode: FundCode,
  mixedMustahiq: boolean,
  balancePaisa: number,
  amountPaisa: number,
): { allowed: boolean; reasonUr: string } {
  if (fundCode === "zakat" && mixedMustahiq) {
    return {
      allowed: false,
      reasonUr: "مخلوط میس (مستحق اور غیر مستحق دونوں) کا خرچ زکوٰۃ سے نہیں ہو سکتا۔",
    };
  }
  const purpose = fundCode === "zakat" ? "mustahiq-food" : "general";
  const rule = canExpenseFromFund(fundCode, purpose);
  if (!rule.allowed) return { allowed: false, reasonUr: rule.reason };
  if (amountPaisa <= 0) return { allowed: false, reasonUr: "رقم صفر سے زیادہ ہونی چاہیے۔" };
  if (!hasSufficientBalance(balancePaisa, amountPaisa)) {
    return { allowed: false, reasonUr: URDU_REJECTIONS["insufficient-balance"] };
  }
  return { allowed: true, reasonUr: "" };
}

/** Per-head mess share for a month (floored to whole rupees; 0 when no residents). */
export function perHeadMessShare(totalPaisa: number, residentCount: number): number {
  if (residentCount <= 0 || totalPaisa <= 0) return 0;
  return Math.floor(totalPaisa / residentCount / 100) * 100;
}

// ---------------------------------------------------------------------------
// Database service (all queries branch-scoped).
// ---------------------------------------------------------------------------

export interface HostelRoomRow {
  id: number;
  roomNo: string;
  capacity: number;
  occupants: number;
}

export async function listRooms(db: Db, branchId: number): Promise<HostelRoomRow[]> {
  const rooms = await db
    .select({ id: hostelRooms.id, roomNo: hostelRooms.roomNo, capacity: hostelRooms.capacity })
    .from(hostelRooms)
    .where(eq(hostelRooms.branchId, branchId))
    .orderBy(asc(hostelRooms.roomNo));
  const out: HostelRoomRow[] = [];
  for (const room of rooms) {
    const occupants = await db
      .select({ id: hostelAssignments.id })
      .from(hostelAssignments)
      .where(
        and(
          eq(hostelAssignments.branchId, branchId),
          eq(hostelAssignments.roomId, room.id),
          isNull(hostelAssignments.endDate),
        ),
      );
    out.push({ ...room, occupants: occupants.length });
  }
  return out;
}

export async function addRoom(
  db: Db,
  branchId: number,
  input: { roomNo: string; capacity: number },
): Promise<{ id: number }> {
  if (!input.roomNo.trim()) throw new Error("کمرے کا نمبر ضروری ہے۔");
  if (input.capacity < 0) throw new Error("گنجائش منفی نہیں ہو سکتی۔");
  const [row] = await db
    .insert(hostelRooms)
    .values({ branchId, roomNo: input.roomNo.trim(), capacity: input.capacity })
    .returning({ id: hostelRooms.id });
  return { id: row.id };
}

export interface AssignmentRow {
  id: number;
  studentId: number;
  studentName: string;
  roomId: number;
  roomNo: string;
  startDate: string;
  endDate: string | null;
  boardingChargePaisa: number | null;
}

/** Active + past assignments for a branch, with the current month's boarding charge. */
export async function listAssignments(db: Db, branchId: number): Promise<AssignmentRow[]> {
  const rows = await db
    .select({
      id: hostelAssignments.id,
      studentId: hostelAssignments.studentId,
      studentName: students.name,
      roomId: hostelAssignments.roomId,
      roomNo: hostelRooms.roomNo,
      startDate: hostelAssignments.startDate,
      endDate: hostelAssignments.endDate,
    })
    .from(hostelAssignments)
    .innerJoin(students, eq(hostelAssignments.studentId, students.id))
    .innerJoin(hostelRooms, eq(hostelAssignments.roomId, hostelRooms.id))
    .where(eq(hostelAssignments.branchId, branchId))
    .orderBy(desc(hostelAssignments.startDate));
  const now = new Date();
  const out: AssignmentRow[] = [];
  for (const r of rows) {
    const bills = await db
      .select({ amountPaisa: feeBills.amountPaisa })
      .from(feeBills)
      .innerJoin(feeHeads, eq(feeBills.feeHeadId, feeHeads.id))
      .where(
        and(
          eq(feeBills.branchId, branchId),
          eq(feeBills.studentId, r.studentId),
          eq(feeHeads.name, HOSTEL_FEE_HEAD_NAME),
          eq(feeBills.month, now.getMonth() + 1),
          eq(feeBills.year, now.getFullYear()),
        ),
      )
      .limit(1);
    out.push({ ...r, boardingChargePaisa: bills[0]?.amountPaisa ?? null });
  }
  return out;
}

/** Number of students currently resident in the hostel (active assignments). */
export async function residentCount(db: Db, branchId: number): Promise<number> {
  const rows = await db
    .select({ id: hostelAssignments.id })
    .from(hostelAssignments)
    .where(
      and(
        eq(hostelAssignments.branchId, branchId),
        isNull(hostelAssignments.endDate),
      ),
    );
  return rows.length;
}

/** Get (or create) the per-branch "ہاسٹل بورڈنگ" fee head. */
export async function getOrCreateHostelFeeHead(db: Db, branchId: number): Promise<{ id: number }> {
  const [existing] = await db
    .select({ id: feeHeads.id })
    .from(feeHeads)
    .where(and(eq(feeHeads.branchId, branchId), eq(feeHeads.name, HOSTEL_FEE_HEAD_NAME)))
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(feeHeads)
    .values({ branchId, name: HOSTEL_FEE_HEAD_NAME, amountPaisa: 0, frequency: "monthly" })
    .returning({ id: feeHeads.id });
  return created;
}

/**
 * Assign a student to a room. When a monthly boarding charge is given, a
 * fee bill for that month is created (unpaid) under the hostel fee head.
 * Rejects if the student already has an active assignment.
 */
export async function assignStudent(
  db: Db,
  branchId: number,
  input: { studentId: number; roomId: number; startDate: string; boardingChargePaisa?: number },
): Promise<{ assignmentId: number; billId: number | null }> {
  const [student] = await db
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.branchId, branchId), eq(students.id, input.studentId)))
    .limit(1);
  if (!student) throw new Error("طالب علم نہیں ملا۔");
  const [room] = await db
    .select({ id: hostelRooms.id })
    .from(hostelRooms)
    .where(and(eq(hostelRooms.branchId, branchId), eq(hostelRooms.id, input.roomId)))
    .limit(1);
  if (!room) throw new Error("کمرہ نہیں ملا۔");
  const active = await db
    .select({ id: hostelAssignments.id })
    .from(hostelAssignments)
    .where(
      and(
        eq(hostelAssignments.branchId, branchId),
        eq(hostelAssignments.studentId, input.studentId),
        isNull(hostelAssignments.endDate),
      ),
    )
    .limit(1);
  if (active.length > 0) throw new Error("اس طالب علم کی ہاسٹل رہائش پہلے سے جاری ہے۔");

  const [assignment] = await db
    .insert(hostelAssignments)
    .values({ branchId, studentId: input.studentId, roomId: input.roomId, startDate: input.startDate })
    .returning({ id: hostelAssignments.id });

  let billId: number | null = null;
  if (input.boardingChargePaisa && input.boardingChargePaisa > 0) {
    const head = await getOrCreateHostelFeeHead(db, branchId);
    const d = new Date(input.startDate + "T00:00:00");
    const [bill] = await db
      .insert(feeBills)
      .values({
        branchId,
        studentId: input.studentId,
        feeHeadId: head.id,
        month: d.getMonth() + 1,
        year: d.getFullYear(),
        amountPaisa: input.boardingChargePaisa,
        status: "unpaid",
      })
      .returning({ id: feeBills.id });
    billId = bill.id;
  }
  return { assignmentId: assignment.id, billId };
}

/** End an assignment (student leaves the hostel). */
export async function endAssignment(db: Db, branchId: number, assignmentId: number, endDate: string): Promise<void> {
  const [row] = await db
    .update(hostelAssignments)
    .set({ endDate })
    .where(and(eq(hostelAssignments.branchId, branchId), eq(hostelAssignments.id, assignmentId)))
    .returning({ id: hostelAssignments.id });
  if (!row) throw new Error("رہائش کا ریکارڈ نہیں ملا۔");
}

export interface MessExpenseRow {
  id: number;
  fundCode: string;
  category: MessCategory;
  amountPaisa: number;
  date: string;
  description: string | null;
}

export async function listMessExpenses(
  db: Db,
  branchId: number,
  month: number,
  year: number,
): Promise<MessExpenseRow[]> {
  const dim = daysInMonth(year, month);
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const to = `${year}-${String(month).padStart(2, "0")}-${String(dim).padStart(2, "0")}`;
  const rows = await db
    .select({
      id: messExpenses.id,
      fundCode: funds.code,
      category: messExpenses.category,
      amountPaisa: messExpenses.amountPaisa,
      date: messExpenses.date,
      description: messExpenses.description,
    })
    .from(messExpenses)
    .innerJoin(funds, eq(messExpenses.fundId, funds.id))
    .where(
      and(
        eq(messExpenses.branchId, branchId),
        gte(messExpenses.date, from),
        lte(messExpenses.date, to),
      ),
    )
    .orderBy(desc(messExpenses.date));
  return rows.map((r) => ({ ...r, category: r.category as MessCategory }));
}

/**
 * Record a mess expense: fund-rules gate first (mixed mess from zakat
 * REJECTED), then a ledger expense + the mess row, in one transaction.
 */
export async function addMessExpense(
  db: Db,
  branchId: number,
  input: {
    fundCode: FundCode;
    category: MessCategory;
    amountPaisa: number;
    date: string;
    description?: string | null;
    mixedMustahiq: boolean;
    userId: number;
  },
): Promise<{ id: number }> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const fund = await getFundByCode(txDb, branchId, input.fundCode);
    if (!fund) throw new Error("فنڈ نہیں ملا۔");
    const balance = await getFundBalance(txDb, fund);
    const gate = validateMessExpense(input.fundCode, input.mixedMustahiq, balance, input.amountPaisa);
    if (!gate.allowed) throw new FundRuleError(gate.reasonUr);

    await postLedgerExpense(txDb, {
      branchId,
      fund,
      balancePaisa: balance,
      purpose: input.fundCode === "zakat" ? "mustahiq-food" : "general",
      amountPaisa: input.amountPaisa,
      category: "mess",
      description: `میس — ${input.description?.trim() || input.category} (${input.date})`,
      referenceType: "mess",
      createdById: input.userId,
    });
    const [row] = await tx
      .insert(messExpenses)
      .values({
        branchId,
        fundId: fund.id,
        category: input.category,
        amountPaisa: input.amountPaisa,
        date: input.date,
        description: input.description?.trim() || null,
        paidById: input.userId,
      })
      .returning({ id: messExpenses.id });
    return { id: row.id };
  });
}

/**
 * Waive a hostel boarding bill from a fund. Mustahiq check comes from the
 * student record; zakat + ghair-mustahiq is REJECTED before any write.
 * A successful waiver writes a zakat ledger expense (purpose
 * student-welfare) and marks the bill waived.
 */
export async function applyHostelWaiver(
  db: Db,
  branchId: number,
  input: { billId: number; fundCode: FundCode; userId: number },
): Promise<{ waivedPaisa: number }> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [bill] = await tx
      .select()
      .from(feeBills)
      .where(and(eq(feeBills.branchId, branchId), eq(feeBills.id, input.billId)))
      .limit(1);
    if (!bill) throw new Error("بل نہیں ملا۔");
    if (bill.status === "waived") throw new Error("یہ بل پہلے ہی معاف ہو چکا ہے۔");
    const [student] = await tx
      .select({ id: students.id, name: students.name, isMustahiq: students.isMustahiq })
      .from(students)
      .where(and(eq(students.branchId, branchId), eq(students.id, bill.studentId)))
      .limit(1);
    if (!student) throw new Error("طالب علم نہیں ملا۔");

    const remaining = bill.amountPaisa - bill.waiverAmountPaisa;
    if (remaining <= 0) throw new Error("اس بل پر معافی کی گنجائش نہیں۔");
    const fund = await getFundByCode(txDb, branchId, input.fundCode);
    if (!fund) throw new Error("فنڈ نہیں ملا۔");
    const balance = await getFundBalance(txDb, fund);
    const gate = validateHostelWaiver(input.fundCode, student.isMustahiq, balance, remaining);
    if (!gate.allowed) throw new FundRuleError(gate.reasonUr);

    await postLedgerExpense(txDb, {
      branchId,
      fund,
      balancePaisa: balance,
      purpose: "student-welfare",
      amountPaisa: remaining,
      category: "hostel-waiver",
      description: `ہاسٹل چھوٹ — ${student.name} (بل #${bill.id})`,
      referenceType: "hostel_waiver",
      referenceId: bill.id,
      createdById: input.userId,
    });
    await tx
      .update(feeBills)
      .set({
        waiverAmountPaisa: bill.amountPaisa,
        zakatWaiver: input.fundCode === "zakat",
        waiverReason: "ہاسٹل بورڈنگ چھوٹ",
        status: "waived",
        updatedAt: new Date(),
      })
      .where(eq(feeBills.id, bill.id));
    return { waivedPaisa: remaining };
  });
}

/** Monthly mess summary: total, per-category totals, per-head share. */
export async function messSummaryForMonth(
  db: Db,
  branchId: number,
  month: number,
  year: number,
): Promise<{
  totalPaisa: number;
  byCategory: Record<string, number>;
  residents: number;
  perHeadPaisa: number;
}> {
  const rows = await listMessExpenses(db, branchId, month, year);
  const totalPaisa = rows.reduce((s, r) => s + r.amountPaisa, 0);
  const byCategory: Record<string, number> = {};
  for (const r of rows) byCategory[r.category] = (byCategory[r.category] ?? 0) + r.amountPaisa;
  const residents = await residentCount(db, branchId);
  return { totalPaisa, byCategory, residents, perHeadPaisa: perHeadMessShare(totalPaisa, residents) };
}

/** Unpaid hostel boarding bills for a branch + month (waiver targets). */
export async function listHostelBills(
  db: Db,
  branchId: number,
  month: number,
  year: number,
): Promise<
  {
    id: number;
    studentId: number;
    studentName: string;
    isMustahiq: boolean;
    amountPaisa: number;
    waiverAmountPaisa: number;
    status: string;
  }[]
> {
  const head = await db
    .select({ id: feeHeads.id })
    .from(feeHeads)
    .where(and(eq(feeHeads.branchId, branchId), eq(feeHeads.name, HOSTEL_FEE_HEAD_NAME)))
    .limit(1);
  if (!head[0]) return [];
  const rows = await db
    .select({
      id: feeBills.id,
      studentId: feeBills.studentId,
      studentName: students.name,
      isMustahiq: students.isMustahiq,
      amountPaisa: feeBills.amountPaisa,
      waiverAmountPaisa: feeBills.waiverAmountPaisa,
      status: feeBills.status,
    })
    .from(feeBills)
    .innerJoin(students, eq(feeBills.studentId, students.id))
    .where(
      and(
        eq(feeBills.branchId, branchId),
        eq(feeBills.feeHeadId, head[0].id),
        eq(feeBills.month, month),
        eq(feeBills.year, year),
      ),
    )
    .orderBy(asc(students.name));
  return rows;
}

/** Ledger mess-expense total for a branch + month (for committee reports). */
export async function messExpenseTotalForMonth(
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
        eq(ledgerEntries.category, "mess"),
        gte(ledgerEntries.date, from),
        lte(ledgerEntries.date, to),
      ),
    );
  return rows.reduce((sum, r) => sum + r.amountPaisa, 0);
}
