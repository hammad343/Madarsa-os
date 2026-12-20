/**
 * fees.ts — module C: Fee heads, monthly bills, payments, zakat waivers,
 * arrears / defaulters.
 *
 * Spec §2.9 / §3.11 / §3.12 / §4 (A2) / §6.3. Branch-scoped everywhere.
 * Ustad sees NOTHING here — fees are EMPTY for that role (spec §7), so
 * every function below rejects the Ustad role up front.
 *
 * Money rules:
 * - Amounts are integer paisa (Rs * 100). Inputs come in as rupees.
 * - A payment writes: fee_payments row + GEN-series receipt row
 *   (receipts + receipt_counters) + a ledger INCOME entry on the Umoomi
 *   fund, all in one transaction. The receipt itself is issued by the
 *   canonical issuer in receipts.ts (`issueReceiptInTx`) — the old
 *   inline GEN writer was removed at integration; the ledger entry it
 *   writes keeps the fee contract (category "fee", referenceType
 *   "fee_payment", referenceId = the fee_payments row).
 * - A zakat fee waiver writes a ledger EXPENSE on the Zakat fund via
 *   ledger.ts postLedgerExpense (fund-rules checked first: zakat →
 *   fee-waiver is ALLOWED only for mustahiq students). Verified number:
 *   Rs 2,000 waiver on a Rs 50,000 zakat balance leaves Rs 48,000.
 * - Arrears carry forward: unpaid/partial bills from earlier months stay
 *   due and are summed in the defaulter list.
 */
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { feeBills, feeHeads, feePayments, receipts, students } from "@/db/schema";
import { ServiceError } from "./madrasa-helpers";
import { ForbiddenError, type CurrentUser } from "./auth";
import { getFundBalance, getFundByCode, postLedgerExpense } from "./ledger";
import { issueReceiptInTx } from "./receipts";
import { parseRsAmount } from "./money";
import { asIsoDate, monthRange, toHijriString, todayIsoDate } from "./madrasa-helpers";

const FEE_ROLES = ["muhtamim", "nazim", "accountant"] as const;

function assertFeeAccess(user: CurrentUser): void {
  if (user.role === "ustad") {
    throw new ForbiddenError("فیس دیکھنے کی آپ کو اجازت نہیں ہے۔");
  }
}

function assertFeeEdit(user: CurrentUser): void {
  assertFeeAccess(user);
  if (!(FEE_ROLES as readonly string[]).includes(user.role)) {
    throw new ForbiddenError("فیس کا کام کرنے کی آپ کو اجازت نہیں ہے۔");
  }
}

/** Bill status from amounts — the single place the rule lives. */
export function billStatusFor(amountPaisa: number, waiverPaisa: number, paidPaisa: number): "unpaid" | "partial" | "paid" | "waived" {
  const due = amountPaisa - waiverPaisa - paidPaisa;
  if (due <= 0) return waiverPaisa > 0 && paidPaisa === 0 ? "waived" : "paid";
  if (paidPaisa > 0 || waiverPaisa > 0) return "partial";
  return "unpaid";
}

export function billDuePaisa(amountPaisa: number, waiverPaisa: number, paidPaisa: number): number {
  return Math.max(0, amountPaisa - waiverPaisa - paidPaisa);
}

/* ---------------- Fee heads ---------------- */

export const feeHeadInputSchema = z.object({
  name: z.string().trim().min(1, "فیس کا نام ضروری ہے۔").max(150),
  amountRs: z.number().positive("رقم صفر سے زیادہ ہونی چاہیے۔").max(10_000_000),
  frequency: z.enum(["monthly", "annual", "one_time"]).optional(),
  isActive: z.boolean().optional(),
});

export interface FeeHeadView {
  id: number;
  name: string;
  amountPaisa: number;
  frequency: "monthly" | "annual" | "one_time";
  isActive: boolean;
}

export async function listFeeHeads(user: CurrentUser, db: Db = getDb()): Promise<FeeHeadView[]> {
  assertFeeAccess(user);
  const rows = await db
    .select()
    .from(feeHeads)
    .where(eq(feeHeads.branchId, user.branchId))
    .orderBy(asc(feeHeads.name));
  return rows.map((r) => ({ id: r.id, name: r.name, amountPaisa: r.amountPaisa, frequency: r.frequency, isActive: r.isActive }));
}

export async function createFeeHead(user: CurrentUser, raw: unknown, db: Db = getDb()): Promise<FeeHeadView> {
  assertFeeEdit(user);
  const parsed = feeHeadInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "فیس ہیڈ کا ڈیٹا درست نہیں۔");
  }
  const [row] = await db
    .insert(feeHeads)
    .values({
      branchId: user.branchId,
      name: parsed.data.name,
      amountPaisa: parseRsAmount(parsed.data.amountRs) ?? 0,
      frequency: parsed.data.frequency ?? "monthly",
      isActive: parsed.data.isActive ?? true,
    })
    .returning();
  return { id: row.id, name: row.name, amountPaisa: row.amountPaisa, frequency: row.frequency, isActive: row.isActive };
}

export async function updateFeeHead(
  user: CurrentUser,
  id: number,
  raw: unknown,
  db: Db = getDb(),
): Promise<FeeHeadView> {
  assertFeeEdit(user);
  const parsed = feeHeadInputSchema.partial().safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "فیس ہیڈ کا ڈیٹا درست نہیں۔");
  }
  const [existing] = await db
    .select({ id: feeHeads.id })
    .from(feeHeads)
    .where(and(eq(feeHeads.id, id), eq(feeHeads.branchId, user.branchId)))
    .limit(1);
  if (!existing) throw new ServiceError("فیس ہیڈ نہیں ملا۔");
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.amountRs !== undefined) patch.amountPaisa = parseRsAmount(parsed.data.amountRs) ?? 0;
  if (parsed.data.frequency !== undefined) patch.frequency = parsed.data.frequency;
  if (parsed.data.isActive !== undefined) patch.isActive = parsed.data.isActive;
  await db.update(feeHeads).set(patch).where(eq(feeHeads.id, id));
  const [row] = await db.select().from(feeHeads).where(eq(feeHeads.id, id)).limit(1);
  return { id: row.id, name: row.name, amountPaisa: row.amountPaisa, frequency: row.frequency, isActive: row.isActive };
}

/* ---------------- Bills ---------------- */

export interface BillView {
  id: number;
  studentId: number;
  studentName: string;
  feeHeadId: number;
  feeHeadName: string;
  month: number;
  year: number;
  amountPaisa: number;
  waiverAmountPaisa: number;
  paidPaisa: number;
  duePaisa: number;
  status: "unpaid" | "partial" | "paid" | "waived";
  dueDate: string | null;
  zakatWaiver: boolean;
}

/** Paid totals per bill id (one query, joined in JS). */
async function paidByBill(db: Db, branchId: number, billIds: number[]): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (billIds.length === 0) return map;
  const rows = await db
    .select({ feeBillId: feePayments.feeBillId, amountPaisa: feePayments.amountPaisa })
    .from(feePayments)
    .where(eq(feePayments.branchId, branchId));
  for (const r of rows) {
    if (!billIds.includes(r.feeBillId)) continue;
    map.set(r.feeBillId, (map.get(r.feeBillId) ?? 0) + r.amountPaisa);
  }
  return map;
}

function toBillView(
  b: typeof feeBills.$inferSelect,
  studentName: string,
  headName: string,
  paidPaisa: number,
): BillView {
  return {
    id: b.id,
    studentId: b.studentId,
    studentName,
    feeHeadId: b.feeHeadId,
    feeHeadName: headName,
    month: b.month,
    year: b.year,
    amountPaisa: b.amountPaisa,
    waiverAmountPaisa: b.waiverAmountPaisa,
    paidPaisa,
    duePaisa: billDuePaisa(b.amountPaisa, b.waiverAmountPaisa, paidPaisa),
    status: b.status,
    dueDate: asIsoDate(b.dueDate),
    zakatWaiver: b.zakatWaiver,
  };
}

export async function listBills(
  user: CurrentUser,
  opts: { month?: number; year?: number; studentId?: number; status?: BillView["status"] } = {},
  db: Db = getDb(),
): Promise<BillView[]> {
  assertFeeAccess(user);
  const rows = await db
    .select({
      bill: feeBills,
      studentName: students.name,
      headName: feeHeads.name,
    })
    .from(feeBills)
    .innerJoin(students, eq(feeBills.studentId, students.id))
    .innerJoin(feeHeads, eq(feeBills.feeHeadId, feeHeads.id))
    .where(eq(feeBills.branchId, user.branchId))
    .orderBy(desc(feeBills.year), desc(feeBills.month), asc(students.name));
  const paid = await paidByBill(db, user.branchId, rows.map((r) => r.bill.id));
  let out = rows.map((r) => toBillView(r.bill, r.studentName, r.headName, paid.get(r.bill.id) ?? 0));
  if (opts.month !== undefined) out = out.filter((b) => b.month === opts.month);
  if (opts.year !== undefined) out = out.filter((b) => b.year === opts.year);
  if (opts.studentId !== undefined) out = out.filter((b) => b.studentId === opts.studentId);
  if (opts.status) out = out.filter((b) => b.status === opts.status);
  return out;
}

export interface BillDetail extends BillView {
  payments: { id: number; amountPaisa: number; method: string; paidDate: string; receiptSerial: string | null }[];
  isMustahiq: boolean;
  guardianPhone: string | null;
}

export async function getBill(user: CurrentUser, billId: number, db: Db = getDb()): Promise<BillDetail> {
  assertFeeAccess(user);
  const bills = await listBills(user, {}, db);
  const bill = bills.find((b) => b.id === billId);
  if (!bill) throw new ServiceError("بل نہیں ملا۔");
  const [student] = await db
    .select({ isMustahiq: students.isMustahiq, guardianPhone: students.guardianPhone })
    .from(students)
    .where(and(eq(students.id, bill.studentId), eq(students.branchId, user.branchId)))
    .limit(1);
  const payRows = await db
    .select({
      id: feePayments.id,
      amountPaisa: feePayments.amountPaisa,
      method: feePayments.paymentMethod,
      paidDate: feePayments.paidDate,
      receiptId: feePayments.receiptId,
    })
    .from(feePayments)
    .where(and(eq(feePayments.branchId, user.branchId), eq(feePayments.feeBillId, billId)))
    .orderBy(desc(feePayments.paidDate));
  const receiptRows = await db
    .select({ id: receipts.id, serial: receipts.serial })
    .from(receipts)
    .where(eq(receipts.branchId, user.branchId));
  const serialById = new Map(receiptRows.map((r) => [r.id, r.serial]));
  return {
    ...bill,
    isMustahiq: student?.isMustahiq ?? false,
    guardianPhone: student?.guardianPhone ?? null,
    payments: payRows.map((p) => ({
      id: p.id,
      amountPaisa: p.amountPaisa,
      method: p.method,
      paidDate: p.paidDate instanceof Date ? p.paidDate.toISOString() : String(p.paidDate),
      receiptSerial: p.receiptId ? (serialById.get(p.receiptId) ?? null) : null,
    })),
  };
}

/**
 * Generate monthly bills for a month/year: every ACTIVE student × every
 * ACTIVE monthly fee head (annual heads only in January; one-time heads
 * are never auto-billed). Existing bills are skipped — re-running the
 * same month creates nothing twice. Arrears are NOT re-billed: old
 * unpaid bills stay due and show in the defaulter list.
 */
export async function generateMonthlyBills(
  user: CurrentUser,
  month: number,
  year: number,
  db: Db = getDb(),
): Promise<{ created: number; skipped: number; month: number; year: number }> {
  assertFeeEdit(user);
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ServiceError("مہینہ/سال درست نہیں۔");
  }
  const heads = await db
    .select()
    .from(feeHeads)
    .where(and(eq(feeHeads.branchId, user.branchId), eq(feeHeads.isActive, true)));
  const billable = heads.filter((h) => h.frequency === "monthly" || (h.frequency === "annual" && month === 1));
  const kids = await db
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.branchId, user.branchId), eq(students.status, "active")));
  const existing = await db
    .select({ studentId: feeBills.studentId, feeHeadId: feeBills.feeHeadId })
    .from(feeBills)
    .where(and(eq(feeBills.branchId, user.branchId), eq(feeBills.month, month), eq(feeBills.year, year)));
  const existingKeys = new Set(existing.map((e) => `${e.studentId}:${e.feeHeadId}`));
  const { end } = monthRange(year, month);
  const hijri = toHijriString(`${year}-${String(month).padStart(2, "0")}-01`);
  let created = 0;
  let skipped = 0;
  for (const kid of kids) {
    for (const head of billable) {
      if (existingKeys.has(`${kid.id}:${head.id}`)) {
        skipped += 1;
        continue;
      }
      await db.insert(feeBills).values({
        branchId: user.branchId,
        studentId: kid.id,
        feeHeadId: head.id,
        month,
        year,
        hijriMonth: hijri,
        amountPaisa: head.amountPaisa,
        dueDate: end,
      });
      created += 1;
    }
  }
  return { created, skipped, month, year };
}

/* ---------------- Payments ---------------- */

export const paymentInputSchema = z.object({
  amountRs: z.number().positive("رقم صفر سے زیادہ ہونی چاہیے۔"),
  method: z.enum(["cash", "jazzcash", "easypaisa", "bank"]).optional(),
});

export interface PaymentResult {
  paymentId: number;
  billId: number;
  amountPaisa: number;
  receiptSerial: string;
  billStatus: BillView["status"];
  duePaisa: number;
}

/**
 * Record a fee payment. One transaction: fee_payments row + GEN receipt
 * + ledger INCOME on the Umoomi fund + bill status update. Overpayment
 * is rejected — a payment may never exceed the bill's remaining due.
 */
export async function recordFeePayment(
  user: CurrentUser,
  billId: number,
  raw: unknown,
  db: Db = getDb(),
): Promise<PaymentResult> {
  assertFeeEdit(user);
  const parsed = paymentInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "ادائیگی کا ڈیٹا درست نہیں۔");
  }
  const amountPaisa = parseRsAmount(parsed.data.amountRs);
  if (amountPaisa === null || amountPaisa <= 0) throw new ServiceError("رقم درست نہیں۔");

  const bill = await getBill(user, billId, db);
  if (bill.duePaisa <= 0) throw new ServiceError("اس بل پر کوئی بقایا نہیں — پہلے سے ادا ہو چکا ہے۔");
  if (amountPaisa > bill.duePaisa) {
    throw new ServiceError("ادائیگی بقایا رقم سے زیادہ نہیں ہو سکتی۔");
  }
  const umoomi = await getFundByCode(db, user.branchId, "umoomi");
  if (!umoomi) throw new ServiceError("عمومی فنڈ نہیں ملا — پہلے سیٹ اپ مکمل کریں۔");

  const method = parsed.data.method ?? "cash";
  const hijri = toHijriString(todayIsoDate());
  const description = `فیس — ${bill.studentName} — ${bill.feeHeadName} ${bill.month}/${bill.year}`;

  const result = await db.transaction(async (tx) => {
    const [payment] = await tx
      .insert(feePayments)
      .values({
        branchId: user.branchId,
        feeBillId: billId,
        studentId: bill.studentId,
        amountPaisa,
        paymentMethod: method,
        receivedById: user.id,
      })
      .returning({ id: feePayments.id });

    // GEN receipt + ledger INCOME on Umoomi, via the canonical issuer
    // (receipts.ts) — same transaction as the payment row, so a failure
    // anywhere rolls everything back. The ledger entry keeps the fee
    // contract: category "fee", referenceType "fee_payment",
    // referenceId = the fee_payments row.
    const issued = await issueReceiptInTx(tx, user, {
      fundId: umoomi.id,
      amountPaisa,
      paymentMethod: method,
      hijriDate: hijri,
      remarks: description,
      ledgerCategory: "fee",
      ledgerReferenceType: "fee_payment",
      ledgerReferenceId: payment.id,
      ledgerDescription: description,
    });
    const serial = issued.serial;
    const receipt = { id: issued.receiptId };

    const newPaid = bill.paidPaisa + amountPaisa;
    const newStatus = billStatusFor(bill.amountPaisa, bill.waiverAmountPaisa, newPaid);
    await tx
      .update(feeBills)
      .set({ status: newStatus, updatedAt: new Date() })
      .where(eq(feeBills.id, billId));
    await tx.update(feePayments).set({ receiptId: receipt.id }).where(eq(feePayments.id, payment.id));

    return {
      paymentId: payment.id,
      billId,
      amountPaisa,
      receiptSerial: serial,
      billStatus: newStatus,
      duePaisa: billDuePaisa(bill.amountPaisa, bill.waiverAmountPaisa, newPaid),
    };
  });
  return result;
}

/* ---------------- Zakat fee waiver ---------------- */

export const waiverInputSchema = z.object({
  amountRs: z.number().positive("رقم صفر سے زیادہ ہونی چاہیے۔"),
  reason: z.string().trim().max(300).nullable().optional(),
});

export interface WaiverResult {
  billId: number;
  waivedPaisa: number;
  billStatus: BillView["status"];
  duePaisa: number;
  zakatBalancePaisa: number;
}

/**
 * Zakat fee waiver (spec §4 A2 / §6.3). Only for MUSTAHIQ students —
 * a non-mustahiq waiver from zakat is rejected. The waiver posts a
 * ledger EXPENSE on the Zakat fund (fund-rules checked inside
 * postLedgerExpense) and flags the bill. Verified: Rs 2,000 waiver on
 * Rs 50,000 zakat leaves Rs 48,000.
 */
export async function applyZakatWaiver(
  user: CurrentUser,
  billId: number,
  raw: unknown,
  db: Db = getDb(),
): Promise<WaiverResult> {
  assertFeeEdit(user);
  const parsed = waiverInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "چھوٹ کا ڈیٹا درست نہیں۔");
  }
  const amountPaisa = parseRsAmount(parsed.data.amountRs);
  if (amountPaisa === null || amountPaisa <= 0) throw new ServiceError("رقم درست نہیں۔");

  const bill = await getBill(user, billId, db);
  if (!bill.isMustahiq) {
    throw new ServiceError("زکوٰۃ سے چھوٹ صرف مستحق طالب علم کو مل سکتی ہے۔");
  }
  if (bill.duePaisa <= 0) throw new ServiceError("اس بل پر کوئی بقایا نہیں — چھوٹ کی گنجائش نہیں۔");
  if (amountPaisa > bill.duePaisa) {
    throw new ServiceError("چھوٹ بقایا رقم سے زیادہ نہیں ہو سکتی۔");
  }
  const zakat = await getFundByCode(db, user.branchId, "zakat");
  if (!zakat) throw new ServiceError("زکوٰۃ فنڈ نہیں ملا — پہلے سیٹ اپ مکمل کریں۔");
  const balance = await getFundBalance(db, zakat);

  const newWaiver = bill.waiverAmountPaisa + amountPaisa;
  const newStatus = billStatusFor(bill.amountPaisa, newWaiver, bill.paidPaisa);
  const description = `فیس چھوٹ (زکوٰۃ) — ${bill.studentName} — ${bill.feeHeadName} ${bill.month}/${bill.year}`;
  const hijri = toHijriString(todayIsoDate());

  const newBalance = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const { newBalancePaisa } = await postLedgerExpense(txDb, {
      branchId: user.branchId,
      fund: zakat,
      balancePaisa: balance,
      purpose: "fee-waiver",
      amountPaisa,
      category: "fee-waiver",
      description,
      referenceType: "fee_waiver",
      referenceId: billId,
      hijriDate: hijri,
      createdById: user.id,
    });
    await tx
      .update(feeBills)
      .set({
        waiverAmountPaisa: newWaiver,
        waiverReason: parsed.data.reason ?? "زکوٰۃ سے فیس چھوٹ",
        zakatWaiver: true,
        status: newStatus,
        updatedAt: new Date(),
      })
      .where(eq(feeBills.id, billId));
    return newBalancePaisa;
  });

  return {
    billId,
    waivedPaisa: amountPaisa,
    billStatus: newStatus,
    duePaisa: billDuePaisa(bill.amountPaisa, newWaiver, bill.paidPaisa),
    zakatBalancePaisa: newBalance,
  };
}

/* ---------------- Defaulters (arrears carried forward) ---------------- */

export interface DefaulterView {
  studentId: number;
  studentName: string;
  guardianPhone: string | null;
  totalDuePaisa: number;
  unpaidBills: number;
  oldestDueDate: string | null;
}

/** Students with unpaid/partial bills (any month) — arrears carried forward, oldest first. */
export async function getDefaulters(user: CurrentUser, db: Db = getDb()): Promise<DefaulterView[]> {
  assertFeeAccess(user);
  const bills = await listBills(user, {}, db);
  const byStudent = new Map<number, DefaulterView>();
  const phones = new Map<number, string | null>();
  const kids = await db
    .select({ id: students.id, guardianPhone: students.guardianPhone })
    .from(students)
    .where(eq(students.branchId, user.branchId));
  for (const k of kids) phones.set(k.id, k.guardianPhone);
  for (const b of bills) {
    if (b.duePaisa <= 0) continue;
    let d = byStudent.get(b.studentId);
    if (!d) {
      d = { studentId: b.studentId, studentName: b.studentName, guardianPhone: phones.get(b.studentId) ?? null, totalDuePaisa: 0, unpaidBills: 0, oldestDueDate: null };
      byStudent.set(b.studentId, d);
    }
    d.totalDuePaisa += b.duePaisa;
    d.unpaidBills += 1;
    if (b.dueDate && (d.oldestDueDate === null || b.dueDate < d.oldestDueDate)) d.oldestDueDate = b.dueDate;
  }
  return [...byStudent.values()].sort((a, b) => b.totalDuePaisa - a.totalDuePaisa);
}

/** Month summary for the fees page header. */
export async function feeMonthSummary(
  user: CurrentUser,
  month: number,
  year: number,
  db: Db = getDb(),
): Promise<{ billedPaisa: number; paidPaisa: number; waivedPaisa: number; duePaisa: number; bills: number }> {
  assertFeeAccess(user);
  const bills = await listBills(user, { month, year }, db);
  return {
    billedPaisa: bills.reduce((s, b) => s + b.amountPaisa, 0),
    paidPaisa: bills.reduce((s, b) => s + b.paidPaisa, 0),
    waivedPaisa: bills.reduce((s, b) => s + b.waiverAmountPaisa, 0),
    duePaisa: bills.reduce((s, b) => s + b.duePaisa, 0),
    bills: bills.length,
  };
}
