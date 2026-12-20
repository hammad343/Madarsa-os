/**
 * masjid.ts — Masjid module (module E).
 *
 * The masjid is a SEPARATE world from the madrasa: separate funds
 * (Tameer-e-Masjid / Masjid Umoomi / Sadqa-e-Masjid), MSJ-series receipts,
 * its own staff (Imam / Muazzin / Khadim) and expenses. Masjid balances
 * NEVER appear in madrasa balances, totals or the madrasa part of any
 * report — separate queries, separate report section.
 *
 * HARD RULES (all enforced here, through src/lib/fund-rules.ts):
 * - zakat → masjid is BLOCKED on all four paths: receipt, transfer,
 *   expense, salary.
 * - Salary is paid ONLY from the Masjid Umoomi fund — never from Tameer.
 * - Electricity (bijli) is NEVER paid from a Tameer fund (madrasa or masjid).
 * - No fund may go negative.
 *
 * Pure rule functions (no DB) are exported for tests; the DB service
 * functions take a Drizzle `db` so tests can pass a test DB.
 */

import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import {
  donors,
  funds,
  ledgerEntries,
  masjidExpenses,
  namazTimings,
  payroll,
  receipts,
  staff,
  staffAttendance,
} from "@/db/schema";
import { computeNetPay } from "./calculations";
import { rsToPaisa } from "./format";
import { todayIsoDate, waMeLink } from "./madrasa-helpers";
import { issueReceiptInTx } from "./receipts";
import {
  canExpenseFromFund,
  canTransfer,
  formatSerial,
  FundRuleError,
  hasSufficientBalance,
  isMasjidFund,
  type ExpensePurpose,
  type FundCode,
} from "./fund-rules";

export type { ExpensePurpose, FundCode } from "./fund-rules";

/**
 * The single fund-rule error type — defined in fund-rules.ts, re-exported
 * here so existing importers (branches.ts, notices.ts) keep working.
 * `message` IS the Urdu rejection; `.urdu` is the same.
 */
export { FundRuleError };

/** todayISODate / waMeLink: canonical in madrasa-helpers.ts, re-exported here. */
const todayISODate = todayIsoDate;
export { todayISODate, waMeLink };

/** "HH:MM" 24-hour time, e.g. "05:15" — the format namaz timings use. */
export function isValidPrayerTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export type MasjidStaffRole = "imam" | "muazzin" | "khadim";
export const MASJID_STAFF_ROLES: MasjidStaffRole[] = ["imam", "muazzin", "khadim"];

export type MasjidExpenseCategory = "bijli" | "pani" | "safai" | "maintenance" | "construction" | "other";

export const MASJID_EXPENSE_LABELS_UR: Record<MasjidExpenseCategory, string> = {
  bijli: "بجلی",
  pani: "پانی",
  safai: "صفائی",
  maintenance: "مرمت",
  construction: "تعمیر",
  other: "دیگر",
};

export type Role = "muhtamim" | "nazim" | "ustad" | "accountant";

export interface SessionUser {
  id: number;
  branchId: number;
  name: string;
  role: Role;
}

// ---------------------------------------------------------------------------
// Pure rules (no DB) — tested in src/lib/__tests__/masjid.test.ts
// ---------------------------------------------------------------------------

/** MSJ serial: number 1 → "MSJ-0001", 42 → "MSJ-0042". Delegates to the canonical serial formatter. */
export function formatMasjidSerial(n: number): string {
  return formatSerial("MSJ", n);
}

/** Receipt share text — canonical in madrasa-helpers.ts, re-exported here. */
export { masjidReceiptWhatsAppText } from "./madrasa-helpers";

/**
 * May a masjid receipt be recorded against this fund? A masjid receipt may
 * ONLY come from a masjid fund. Zakat (or any madrasa fund) funding a
 * masjid receipt is blocked — spec §4 rule #4.
 */
export function validateMasjidReceiptFund(fundCode: FundCode): { allowed: boolean; reason: string } {
  if (fundCode === "zakat") {
    return { allowed: false, reason: "زکوٰۃ سے مسجد کی رسید نہیں کاٹی جا سکتی۔" };
  }
  if (!isMasjidFund(fundCode)) {
    return { allowed: false, reason: "مدرسہ کے فنڈ سے مسجد کی رسید نہیں کاٹی جا سکتی۔ مسجد کی رسید صرف مسجد کے فنڈ سے ہوتی ہے۔" };
  }
  return { allowed: true, reason: "" };
}

/** Map a masjid expense category to the fund-rules purpose it checks against. */
export function masjidExpensePurpose(category: MasjidExpenseCategory): ExpensePurpose {
  if (category === "construction") return "construction";
  if (category === "bijli") return "electricity";
  return "general";
}

/**
 * May this expense be paid from this fund? Zakat → any masjid expense is
 * blocked (spec §4 rule #6); Tameer pays construction only — bijli from
 * Tameer is blocked (spec §4 rule #9).
 */
export function validateMasjidExpense(
  fundCode: FundCode,
  category: MasjidExpenseCategory,
): { allowed: boolean; reason: string } {
  if (fundCode === "zakat") {
    return { allowed: false, reason: "مسجد کا خرچ زکوٰۃ سے نہیں ہو سکتا۔" };
  }
  if (!isMasjidFund(fundCode)) {
    return { allowed: false, reason: "مدرسہ کے فنڈ سے مسجد کا خرچ نہیں ہو سکتا۔ مسجد کا خرچ صرف مسجد کے فنڈ سے ہوتا ہے۔" };
  }
  const r = canExpenseFromFund(fundCode, masjidExpensePurpose(category));
  if (!r.allowed) {
    if (fundCode === "masjid_tameer" && category === "bijli") {
      return { allowed: false, reason: "تعمیر مسجد کے فنڈ سے بجلی کا خرچ نہیں ہو سکتا۔" };
    }
    if (fundCode === "masjid_tameer") {
      return { allowed: false, reason: "تعمیر مسجد کا فنڈ صرف تعمیر کے کاموں کے لیے ہے۔" };
    }
    return { allowed: false, reason: "اس فنڈ سے یہ خرچ نہیں ہو سکتا۔" };
  }
  return { allowed: true, reason: "" };
}

/**
 * May this fund pay a masjid staff salary? ONLY Masjid Umoomi.
 * Zakat → salary blocked (spec §4 rule #7); Tameer → salary blocked
 * (spec §4 rule #8); Masjid Sadqa → salary blocked (build decision:
 * sadqa is for welfare, salaries come from the general masjid fund).
 */
export function validateMasjidSalaryFund(fundCode: FundCode): { allowed: boolean; reason: string } {
  if (fundCode === "zakat") {
    return { allowed: false, reason: "زکوٰۃ سے مسجد کے عملے کی تنخواہ نہیں دی جا سکتی۔" };
  }
  if (fundCode === "masjid_tameer") {
    return { allowed: false, reason: "تعمیر مسجد کے فنڈ سے تنخواہ نہیں دی جا سکتی۔" };
  }
  if (fundCode === "masjid_sadqa") {
    return { allowed: false, reason: "صدقہ مسجد کے فنڈ سے تنخواہ نہیں دی جا سکتی۔ تنخواہ صرف مسجد عمومی فنڈ سے ہوتی ہے۔" };
  }
  if (fundCode !== "masjid_umoomi") {
    return { allowed: false, reason: "مسجد کے عملے کی تنخواہ صرف مسجد عمومی فنڈ سے دی جا سکتی ہے۔" };
  }
  return { allowed: true, reason: "" };
}

/** May money move from `from` to `to`? Zakat → masjid is blocked (spec §4 rule #5). */
export function validateMasjidTransfer(from: FundCode, to: FundCode): { allowed: boolean; reason: string } {
  const r = canTransfer(from, to);
  if (r.allowed) return { allowed: true, reason: "" };
  if (from === "zakat") {
    return { allowed: false, reason: "زکوٰۃ کا پیسہ مسجد میں منتقل نہیں ہو سکتا۔" };
  }
  return { allowed: false, reason: "مسجد کے فنڈز آپس میں منتقل نہیں ہو سکتے — ہر فنڈ الگ رہتا ہے۔" };
}

/** What may a role see / do in the masjid module? Ustad sees timings ONLY. */
export function masjidAccessForRole(role: Role): {
  canSeeMoney: boolean;
  canSeeTimings: boolean;
  canEditTimings: boolean;
} {
  if (role === "ustad") return { canSeeMoney: false, canSeeTimings: true, canEditTimings: false };
  if (role === "accountant") return { canSeeMoney: true, canSeeTimings: true, canEditTimings: false };
  // muhtamim + nazim: full masjid access, including timings edit.
  return { canSeeMoney: true, canSeeTimings: true, canEditTimings: true };
}

// ---------------------------------------------------------------------------
// Pure balance maths (no DB)
// ---------------------------------------------------------------------------

export interface FundRow {
  id: number;
  code: string;
  kind: "madrasa" | "masjid";
  openingBalancePaisa: number;
}

export interface LedgerRow {
  fundId: number;
  type: "income" | "expense" | "transfer";
  amountPaisa: number;
  /**
   * Transfer group id, when this row is a transfer leg. Legs whose group
   * starts with "pending:" are awaiting Nazim approval and move NO money
   * yet — they are excluded from every balance (same rule as ledger.ts).
   */
  transferGroupId?: string | null;
}

export interface FundBalance {
  fundId: number;
  code: string;
  kind: "madrasa" | "masjid";
  openingPaisa: number;
  incomePaisa: number;
  expensePaisa: number;
  closingPaisa: number;
}

/**
 * Per-fund opening / income / expense / closing. A transfer writes two
 * ledger rows (out = expense, in = income) so it is already reflected here.
 * PENDING transfer legs (transferGroupId "pending:…") are EXCLUDED — they
 * move no money until a Nazim approves (same rule as ledger.ts).
 */
export function computeFundBalances(funds: FundRow[], entries: LedgerRow[]): FundBalance[] {
  return funds.map((f) => {
    let income = 0;
    let expense = 0;
    for (const e of entries) {
      if (e.fundId !== f.id) continue;
      if (e.transferGroupId?.startsWith("pending:")) continue;
      if (e.type === "income") income += e.amountPaisa;
      else expense += e.amountPaisa;
    }
    return {
      fundId: f.id,
      code: f.code,
      kind: f.kind,
      openingPaisa: f.openingBalancePaisa,
      incomePaisa: income,
      expensePaisa: expense,
      closingPaisa: f.openingBalancePaisa + income - expense,
    };
  });
}

/** Madrasa totals — masjid funds are NEVER included (spec §4.4, §6.4). */
export function madrasaTotals(balances: FundBalance[]): { opening: number; income: number; expense: number; closing: number } {
  const rows = balances.filter((b) => b.kind === "madrasa");
  return sumBalances(rows);
}

/** Masjid totals — its own section, never mixed into madrasa totals. */
export function masjidTotals(balances: FundBalance[]): { opening: number; income: number; expense: number; closing: number } {
  const rows = balances.filter((b) => b.kind === "masjid");
  return sumBalances(rows);
}

function sumBalances(rows: FundBalance[]) {
  return {
    opening: rows.reduce((s, r) => s + r.openingPaisa, 0),
    income: rows.reduce((s, r) => s + r.incomePaisa, 0),
    expense: rows.reduce((s, r) => s + r.expensePaisa, 0),
    closing: rows.reduce((s, r) => s + r.closingPaisa, 0),
  };
}

/** Generic branch filter — every query filters branch_id (spec §3). */
export function filterByBranch<T extends { branchId: number }>(rows: T[], branchId: number): T[] {
  return rows.filter((r) => r.branchId === branchId);
}

// ---------------------------------------------------------------------------
// DB services (Drizzle; `db` is injected so tests can pass a test DB)
// ---------------------------------------------------------------------------

export interface FundBalanceRow extends FundBalance {
  nameUr: string;
  nameEn: string;
}

/** All fund balances for one branch, derived from opening + ledger entries. */
export async function getFundBalances(db: Db, branchId: number, kind?: "madrasa" | "masjid"): Promise<FundBalanceRow[]> {
  const fundRows = await db
    .select()
    .from(funds)
    .where(kind ? and(eq(funds.branchId, branchId), eq(funds.kind, kind)) : eq(funds.branchId, branchId));
  const entryRows = await db
    .select({
      fundId: ledgerEntries.fundId,
      type: ledgerEntries.type,
      amountPaisa: ledgerEntries.amountPaisa,
      transferGroupId: ledgerEntries.transferGroupId,
    })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.branchId, branchId));
  const computed = computeFundBalances(
    fundRows.map((f) => ({ id: f.id, code: f.code, kind: f.kind, openingBalancePaisa: f.openingBalancePaisa })),
    entryRows.map((e) => ({
      fundId: e.fundId,
      type: e.type,
      amountPaisa: e.amountPaisa,
      transferGroupId: e.transferGroupId,
    })),
  );
  const byId = new Map(fundRows.map((f) => [f.id, f]));
  return computed.map((c) => ({
    ...c,
    nameUr: byId.get(c.fundId)?.nameUr ?? c.code,
    nameEn: byId.get(c.fundId)?.nameEn ?? c.code,
  }));
}

/** Masjid funds only — never returns a madrasa fund. */
export async function getMasjidFunds(db: Db, branchId: number) {
  return db
    .select()
    .from(funds)
    .where(and(eq(funds.branchId, branchId), eq(funds.kind, "masjid")));
}

async function getFundByCode(db: Db, branchId: number, code: FundCode) {
  const rows = await db
    .select()
    .from(funds)
    .where(and(eq(funds.branchId, branchId), eq(funds.code, code)))
    .limit(1);
  return rows[0] ?? null;
}

async function fundBalancePaisa(db: Db, branchId: number, fundId: number): Promise<number> {
  const balances = await getFundBalances(db, branchId);
  return balances.find((b) => b.fundId === fundId)?.closingPaisa ?? 0;
}

export interface CreateMasjidReceiptInput {
  branchId: number;
  fundCode: FundCode;
  donorName?: string;
  donorPhone?: string;
  amountRs: number;
  paymentMethod?: "cash" | "jazzcash" | "easypaisa" | "bank";
  remarks?: string;
  receivedDate?: string;
}

/**
 * Masjid receipt (MSJ series). The fund MUST be a masjid fund — zakat or
 * any madrasa fund is rejected before anything is written. Issued by the
 * canonical receipt issuer (receipts.ts `issueReceiptInTx`) — the old
 * local counter + receipt + ledger writer was removed at integration.
 * The ledger entry keeps the masjid contract: category "masjid-receipt",
 * description `مسجد رسید <serial>`.
 */
export async function createMasjidReceipt(db: Db, user: SessionUser, input: CreateMasjidReceiptInput) {
  const check = validateMasjidReceiptFund(input.fundCode);
  if (!check.allowed) throw new FundRuleError(check.reason);
  if (!Number.isFinite(input.amountRs) || input.amountRs <= 0) {
    throw new FundRuleError("رقم صفر سے زیادہ ہونی چاہیے۔");
  }
  const amountPaisa = rsToPaisa(input.amountRs);
  const fund = await getFundByCode(db, input.branchId, input.fundCode);
  if (!fund) throw new FundRuleError("مسجد کا فنڈ نہیں ملا۔");

  const donorName = input.donorName?.trim() || undefined;
  const result = await db.transaction(async (tx) =>
    issueReceiptInTx(tx, { ...user, branchId: input.branchId }, {
      fundId: fund.id,
      donorName,
      donorPhone: input.donorPhone,
      amountPaisa,
      paymentMethod: input.paymentMethod ?? "cash",
      receivedDate: input.receivedDate ? new Date(input.receivedDate) : undefined,
      remarks: input.remarks?.trim() || undefined,
      ledgerCategory: "masjid-receipt",
      ledgerDescription: (serial) => `مسجد رسید ${serial}${donorName ? ` — ${donorName}` : ""}`,
    }),
  );
  return { receiptId: result.receiptId, serial: result.serial, number: result.number };
}

export interface CreateMasjidExpenseInput {
  branchId: number;
  fundCode: FundCode;
  category: MasjidExpenseCategory;
  amountRs: number;
  date?: string;
  description?: string;
}

/** Masjid expense — fund rules + non-negative balance enforced before writing. */
export async function createMasjidExpense(db: Db, user: SessionUser, input: CreateMasjidExpenseInput) {
  const check = validateMasjidExpense(input.fundCode, input.category);
  if (!check.allowed) throw new FundRuleError(check.reason);
  if (!Number.isFinite(input.amountRs) || input.amountRs <= 0) {
    throw new FundRuleError("رقم صفر سے زیادہ ہونی چاہیے۔");
  }
  const amountPaisa = rsToPaisa(input.amountRs);
  const fund = await getFundByCode(db, input.branchId, input.fundCode);
  if (!fund) throw new FundRuleError("مسجد کا فنڈ نہیں ملا۔");
  const balance = await fundBalancePaisa(db, input.branchId, fund.id);
  if (!hasSufficientBalance(balance, amountPaisa)) {
    throw new FundRuleError("فنڈ میں اتنی رقم موجود نہیں ہے۔ فنڈ کا بیلنس منفی نہیں ہو سکتا۔");
  }

  const result = await db.transaction(async (tx) => {
    const [expense] = await tx
      .insert(masjidExpenses)
      .values({
        branchId: input.branchId,
        fundId: fund.id,
        category: input.category,
        amountPaisa,
        date: input.date ?? todayISODate(),
        description: input.description?.trim() || null,
        paidById: user.id,
      })
      .returning({ id: masjidExpenses.id });
    await tx.insert(ledgerEntries).values({
      branchId: input.branchId,
      fundId: fund.id,
      type: "expense",
      amountPaisa,
      category: input.category,
      description: `مسجد خرچ — ${MASJID_EXPENSE_LABELS_UR[input.category]}${input.description ? ` — ${input.description}` : ""}`,
      referenceType: "expense",
      referenceId: expense.id,
      createdById: user.id,
    });
    return { expenseId: expense.id };
  });
  return result;
}

export interface MasjidTransferInput {
  branchId: number;
  fromCode: FundCode;
  toCode: FundCode;
  amountRs: number;
  description?: string;
}

/**
 * Masjid transfer. In practice fund-rules.ts blocks every transfer that
 * touches a masjid fund (zakat → masjid, madrasa → masjid, and masjid
 * funds stay separate from each other) — the function exists so the
 * rejection is enforced server-side on this path too, and so a future
 * allowed case would write the two linked ledger rows.
 */
export async function createMasjidTransfer(db: Db, user: SessionUser, input: MasjidTransferInput) {
  const check = validateMasjidTransfer(input.fromCode, input.toCode);
  if (!check.allowed) throw new FundRuleError(check.reason);
  if (!Number.isFinite(input.amountRs) || input.amountRs <= 0) {
    throw new FundRuleError("رقم صفر سے زیادہ ہونی چاہیے۔");
  }
  const amountPaisa = rsToPaisa(input.amountRs);
  const fromFund = await getFundByCode(db, input.branchId, input.fromCode);
  const toFund = await getFundByCode(db, input.branchId, input.toCode);
  if (!fromFund || !toFund) throw new FundRuleError("فنڈ نہیں ملا۔");
  const balance = await fundBalancePaisa(db, input.branchId, fromFund.id);
  if (!hasSufficientBalance(balance, amountPaisa)) {
    throw new FundRuleError("فنڈ میں اتنی رقم موجود نہیں ہے۔ فنڈ کا بیلنس منفی نہیں ہو سکتا۔");
  }
  const groupId = `TRF-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  await db.transaction(async (tx) => {
    await tx.insert(ledgerEntries).values({
      branchId: input.branchId,
      fundId: fromFund.id,
      type: "expense",
      amountPaisa,
      category: "transfer",
      description: input.description?.trim() || `منتقلی — ${fromFund.nameUr} سے ${toFund.nameUr}`,
      referenceType: "transfer",
      transferGroupId: groupId,
      createdById: user.id,
    });
    await tx.insert(ledgerEntries).values({
      branchId: input.branchId,
      fundId: toFund.id,
      type: "income",
      amountPaisa,
      category: "transfer",
      description: input.description?.trim() || `منتقلی — ${fromFund.nameUr} سے ${toFund.nameUr}`,
      referenceType: "transfer",
      transferGroupId: groupId,
      createdById: user.id,
    });
  });
  return { transferGroupId: groupId };
}

// ---------------------------------------------------------------------------
// Masjid staff: Imam / Muazzin / Khadim — attendance + salary
// ---------------------------------------------------------------------------

export interface AddMasjidStaffInput {
  branchId: number;
  name: string;
  role: MasjidStaffRole;
  salaryRs: number;
  phone?: string;
  joiningDate?: string;
}

export async function addMasjidStaff(db: Db, user: SessionUser, input: AddMasjidStaffInput) {
  if (!input.name.trim()) throw new FundRuleError("نام درج کرنا ضروری ہے۔");
  if (!MASJID_STAFF_ROLES.includes(input.role)) throw new FundRuleError("مسجد کے عملے کا عہدہ امام، موذن یا خادم ہونا چاہیے۔");
  if (!Number.isFinite(input.salaryRs) || input.salaryRs < 0) {
    throw new FundRuleError("تنخواہ درست درج کریں۔");
  }
  const [row] = await db
    .insert(staff)
    .values({
      branchId: input.branchId,
      name: input.name.trim(),
      role: input.role,
      phone: input.phone?.trim() || null,
      salaryPaisa: rsToPaisa(input.salaryRs),
      joiningDate: input.joiningDate || null,
      isMasjidStaff: true,
      isActive: true,
    })
    .returning({ id: staff.id });
  return { staffId: row.id };
}

export async function listMasjidStaff(db: Db, branchId: number) {
  return db
    .select()
    .from(staff)
    .where(and(eq(staff.branchId, branchId), eq(staff.isMasjidStaff, true), eq(staff.isActive, true)));
}

export interface MarkMasjidAttendanceInput {
  branchId: number;
  staffId: number;
  date?: string;
  status: "present" | "absent" | "leave" | "half_day";
  note?: string;
}

/** Mark (or update) one day of attendance for a masjid staff member. */
export async function markMasjidStaffAttendance(db: Db, user: SessionUser, input: MarkMasjidAttendanceInput) {
  const date = input.date ?? todayISODate();
  const [member] = await db
    .select()
    .from(staff)
    .where(and(eq(staff.id, input.staffId), eq(staff.branchId, input.branchId), eq(staff.isMasjidStaff, true)))
    .limit(1);
  if (!member) throw new FundRuleError("مسجد کا عملہ نہیں ملا۔");
  const existing = await db
    .select()
    .from(staffAttendance)
    .where(and(eq(staffAttendance.staffId, input.staffId), eq(staffAttendance.date, date)))
    .limit(1);
  if (existing.length > 0) {
    await db
      .update(staffAttendance)
      .set({ status: input.status, note: input.note?.trim() || null, markedById: user.id })
      .where(eq(staffAttendance.id, existing[0].id));
    return { attendanceId: existing[0].id, updated: true };
  }
  const [row] = await db
    .insert(staffAttendance)
    .values({
      branchId: input.branchId,
      staffId: input.staffId,
      date,
      status: input.status,
      note: input.note?.trim() || null,
      markedById: user.id,
    })
    .returning({ id: staffAttendance.id });
  return { attendanceId: row.id, updated: false };
}

/** Today's masjid staff attendance, for the dashboard snapshot. */
export async function getTodayMasjidAttendance(db: Db, branchId: number, date = todayISODate()) {
  return db
    .select({
      staffId: staffAttendance.staffId,
      staffName: staff.name,
      role: staff.role,
      status: staffAttendance.status,
    })
    .from(staffAttendance)
    .innerJoin(staff, eq(staffAttendance.staffId, staff.id))
    .where(and(eq(staffAttendance.branchId, branchId), eq(staffAttendance.date, date)));
}

export interface PayMasjidSalaryInput {
  branchId: number;
  staffId: number;
  month: number;
  year: number;
  fundCode: FundCode;
  attendanceDeductionRs?: number;
  advanceDeductionRs?: number;
  otherDeductionRs?: number;
}

/**
 * Pay a masjid staff member's salary. Fund MUST be Masjid Umoomi
 * (zakat and Tameer are rejected by validateMasjidSalaryFund). Net pay is
 * computed with computeNetPay() — same maths as the madrasa payroll test
 * (30,000 − 1,935 − 5,000 = 23,065). Writes the payroll row + its ledger
 * expense in one transaction.
 */
export async function payMasjidSalary(db: Db, user: SessionUser, input: PayMasjidSalaryInput) {
  const check = validateMasjidSalaryFund(input.fundCode);
  if (!check.allowed) throw new FundRuleError(check.reason);
  const [member] = await db
    .select()
    .from(staff)
    .where(and(eq(staff.id, input.staffId), eq(staff.branchId, input.branchId), eq(staff.isMasjidStaff, true)))
    .limit(1);
  if (!member) throw new FundRuleError("مسجد کا عملہ نہیں ملا۔");
  const fund = await getFundByCode(db, input.branchId, input.fundCode);
  if (!fund) throw new FundRuleError("مسجد کا فنڈ نہیں ملا۔");

  const netPayPaisa = computeNetPay({
    baseSalary: member.salaryPaisa,
    attendanceDeduction: rsToPaisa(input.attendanceDeductionRs ?? 0),
    advanceDeduction: rsToPaisa(input.advanceDeductionRs ?? 0),
    otherDeduction: rsToPaisa(input.otherDeductionRs ?? 0),
  });
  const balance = await fundBalancePaisa(db, input.branchId, fund.id);
  if (!hasSufficientBalance(balance, netPayPaisa)) {
    throw new FundRuleError("مسجد عمومی فنڈ میں اتنی رقم موجود نہیں ہے۔");
  }

  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(payroll)
      .values({
        branchId: input.branchId,
        staffId: input.staffId,
        month: input.month,
        year: input.year,
        baseSalaryPaisa: member.salaryPaisa,
        attendanceDeductionPaisa: rsToPaisa(input.attendanceDeductionRs ?? 0),
        advanceDeductionPaisa: rsToPaisa(input.advanceDeductionRs ?? 0),
        otherDeductionPaisa: rsToPaisa(input.otherDeductionRs ?? 0),
        netPayPaisa,
        status: "paid",
        paidDate: todayISODate(),
      })
      .returning({ id: payroll.id });
    await tx.insert(ledgerEntries).values({
      branchId: input.branchId,
      fundId: fund.id,
      type: "expense",
      amountPaisa: netPayPaisa,
      category: "salary",
      description: `مسجد عملے کی تنخواہ — ${member.name} (${input.month}/${input.year})`,
      referenceType: "payroll",
      referenceId: row.id,
      createdById: user.id,
    });
    return { payrollId: row.id, netPayPaisa };
  });
  return result;
}

// ---------------------------------------------------------------------------
// Namaz timings + Jumu'ah board
// ---------------------------------------------------------------------------

export interface NamazTimingsInput {
  branchId: number;
  date?: string;
  fajr?: string;
  zuhr?: string;
  asr?: string;
  maghrib?: string;
  isha?: string;
  jumuahTime?: string;
  jumuahKhateeb?: string;
}

/** Today's timings, falling back to the most recent row when today has none. */
export async function getNamazTimings(db: Db, branchId: number, date = todayISODate()) {
  const [today] = await db
    .select()
    .from(namazTimings)
    .where(and(eq(namazTimings.branchId, branchId), eq(namazTimings.date, date)))
    .limit(1);
  if (today) return today;
  const [latest] = await db
    .select()
    .from(namazTimings)
    .where(eq(namazTimings.branchId, branchId))
    .orderBy(desc(namazTimings.date))
    .limit(1);
  return latest ?? null;
}

/** Set timings — Muhtamim / Nazim only (enforced here AND in the API route). */
export async function setNamazTimings(db: Db, user: SessionUser, input: NamazTimingsInput) {
  if (!masjidAccessForRole(user.role).canEditTimings) {
    throw new FundRuleError("نماز کے اوقات صرف مہتمم یا ناظم بدل سکتے ہیں۔");
  }
  const date = input.date ?? todayISODate();
  const times: Record<string, string | undefined> = {
    fajr: input.fajr,
    zuhr: input.zuhr,
    asr: input.asr,
    maghrib: input.maghrib,
    isha: input.isha,
    jumuahTime: input.jumuahTime,
  };
  for (const [key, value] of Object.entries(times)) {
    if (value !== undefined && value !== "" && !isValidPrayerTime(value)) {
      throw new FundRuleError(`وقت درست نہیں ہے (${key}) — HH:MM لکھیں، مثلاً 05:15۔`);
    }
  }
  const existing = await db
    .select()
    .from(namazTimings)
    .where(and(eq(namazTimings.branchId, input.branchId), eq(namazTimings.date, date)))
    .limit(1);
  const values = {
    fajr: input.fajr || null,
    zuhr: input.zuhr || null,
    asr: input.asr || null,
    maghrib: input.maghrib || null,
    isha: input.isha || null,
    jumuahTime: input.jumuahTime || null,
    jumuahKhateeb: input.jumuahKhateeb?.trim() || null,
    updatedById: user.id,
    updatedAt: new Date(),
  };
  if (existing.length > 0) {
    await db.update(namazTimings).set(values).where(eq(namazTimings.id, existing[0].id));
    return { timingId: existing[0].id, updated: true };
  }
  const [row] = await db
    .insert(namazTimings)
    .values({ branchId: input.branchId, date, ...values, createdAt: new Date() })
    .returning({ id: namazTimings.id });
  return { timingId: row.id, updated: false };
}

// ---------------------------------------------------------------------------
// Lists + masjid report section (committee report, masjid part)
// ---------------------------------------------------------------------------

export async function getRecentMasjidReceipts(db: Db, branchId: number, limit = 10) {
  return db
    .select({
      id: receipts.id,
      serial: receipts.serial,
      amountPaisa: receipts.amountPaisa,
      receivedDate: receipts.receivedDate,
      donorName: donors.name,
      donorPhone: donors.phone,
      fundNameUr: funds.nameUr,
      fundCode: funds.code,
    })
    .from(receipts)
    .innerJoin(funds, eq(receipts.fundId, funds.id))
    .leftJoin(donors, eq(receipts.donorId, donors.id))
    .where(and(eq(receipts.branchId, branchId), eq(funds.kind, "masjid")))
    .orderBy(desc(receipts.createdAt))
    .limit(limit);
}

export async function getRecentMasjidExpenses(db: Db, branchId: number, limit = 10) {
  return db
    .select({
      id: masjidExpenses.id,
      category: masjidExpenses.category,
      amountPaisa: masjidExpenses.amountPaisa,
      date: masjidExpenses.date,
      description: masjidExpenses.description,
      fundNameUr: funds.nameUr,
    })
    .from(masjidExpenses)
    .innerJoin(funds, eq(masjidExpenses.fundId, funds.id))
    .where(eq(masjidExpenses.branchId, branchId))
    .orderBy(desc(masjidExpenses.createdAt))
    .limit(limit);
}

/**
 * Masjid section of the committee report for one branch — per-fund
 * opening / income / expense / closing, masjid funds only. The reports
 * module owns the report page; this is the masjid section it embeds
 * (same shape as the madrasa section, separate totals).
 */
export async function getMasjidReportSection(db: Db, branchId: number) {
  const balances = await getFundBalances(db, branchId, "masjid");
  return {
    branchId,
    funds: balances,
    totals: masjidTotals(balances),
  };
}

/** Recent madrasa receipts (for the dashboard) — masjid receipts excluded. */
export async function getRecentMadrasaReceipts(db: Db, branchId: number, limit = 5) {
  return db
    .select({
      id: receipts.id,
      serial: receipts.serial,
      amountPaisa: receipts.amountPaisa,
      receivedDate: receipts.receivedDate,
      donorName: donors.name,
      fundNameUr: funds.nameUr,
    })
    .from(receipts)
    .innerJoin(funds, eq(receipts.fundId, funds.id))
    .leftJoin(donors, eq(receipts.donorId, donors.id))
    .where(and(eq(receipts.branchId, branchId), eq(funds.kind, "madrasa")))
    .orderBy(desc(receipts.createdAt))
    .limit(limit);
}
