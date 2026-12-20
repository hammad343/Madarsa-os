/**
 * ledger.ts — SHARED helper (module D). Fund-balance math + the single
 * audited money-write path used by payroll (salary) and hostel/mess
 * (mess expenses, hostel waivers).
 *
 * Every write goes through fund-rules.ts FIRST: purpose check, then
 * sufficient-balance check. A rejected write writes NOTHING and throws a
 * FundRuleError carrying a clear Urdu rejection message (spec §4: every
 * rejection must mention zakat and the reason).
 */
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, lte, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { funds, ledgerEntries } from "@/db/schema";
import type { CurrentUser } from "./auth";
import {
  canExpenseFromFund,
  canTransfer,
  FundRuleError,
  hasSufficientBalance,
  isMadrasaFund,
  isMasjidFund,
  isZakatFund,
  type ExpensePurpose,
  type FundCode,
} from "./fund-rules";

/** The single fund-rule error type — defined in fund-rules.ts, re-exported here. */
export { FundRuleError };

/** Urdu rejection messages (spec §4 — each names zakat and the reason). */
export const URDU_REJECTIONS: Record<string, string> = {
  salary:
    "زکوٰۃ سے تنخواہ نہیں دی جا سکتی۔ تنخواہ صرف عمومی (یا صدقہ/فطرانہ) فنڈ سے دیں۔",
  "general-transfer": "زکوٰۃ کا پیسہ عمومی فنڈ میں منتقل نہیں ہو سکتا۔",
  masjid: "زکوٰۃ کا پیسہ مسجد پر خرچ نہیں ہو سکتا۔",
  electricity: "زکوٰۃ سے بجلی/پانی کا خرچ نہیں ہو سکتا۔",
  construction: "زکوٰۃ سے تعمیر کا خرچ نہیں ہو سکتا۔",
  general: "زکوٰۃ صرف مستحق طلبہ کی فلاح پر خرچ ہو سکتی ہے۔",
  "tameer-salary": "تعمیر کے فنڈ سے تنخواہ نہیں دی جا سکتی۔",
  "tameer-electricity": "تعمیر کے فنڈ سے بجلی کا خرچ نہیں ہو سکتا۔",
  negative: "فنڈ کا بیلنس منفی نہیں ہو سکتا — اس فنڈ میں اتنی رقم موجود نہیں۔",
  "insufficient-balance": "اس فنڈ میں اتنی رقم موجود نہیں۔",
};

export interface FundRow {
  id: number;
  branchId: number;
  code: FundCode;
  openingBalancePaisa: number;
  isZakat: boolean;
}

export interface LedgerEntryRow {
  fundId: number;
  type: "income" | "expense" | "transfer";
  amountPaisa: number;
  /** Free category, e.g. "transfer" for transfer legs. */
  category?: string | null;
  /** Transfer group id, if this row is a transfer leg. */
  transferGroupId?: string | null;
}

/**
 * Current balance of one fund, from its ledger rows (pure over rows, so
 * tests can call it without a DB):
 * opening + income − expense. Transfers are stored as two rows (an
 * expense out of one fund, an income into the other) so they fold in.
 */
export function computeFundBalance(
  openingBalancePaisa: number,
  entries: LedgerEntryRow[],
  fundId: number,
): number {
  let balance = openingBalancePaisa;
  for (const e of entries) {
    if (e.fundId !== fundId) continue;
    // Pending transfers (awaiting Nazim approval) move NO money yet.
    if (e.transferGroupId?.startsWith("pending:")) continue;
    if (e.type === "income") balance += e.amountPaisa;
    else balance -= e.amountPaisa; // expense + transfer-out both subtract
  }
  return balance;
}

/** Load one fund row for a branch (null when the branch has no such fund). */
export async function getFundByCode(
  db: Db,
  branchId: number,
  code: FundCode,
): Promise<FundRow | null> {
  const [row] = await db
    .select({
      id: funds.id,
      branchId: funds.branchId,
      code: funds.code,
      openingBalancePaisa: funds.openingBalancePaisa,
      isZakat: funds.isZakat,
    })
    .from(funds)
    .where(and(eq(funds.branchId, branchId), eq(funds.code, code)))
    .limit(1);
  return row ? { ...row, code: row.code as FundCode } : null;
}

/** Current balance of a fund from the live ledger (DB). */
export async function getFundBalance(db: Db, fund: FundRow): Promise<number> {
  const [row] = await db
    .select({
      income: sql<number>`coalesce(sum(case when ${ledgerEntries.type} = 'income' then ${ledgerEntries.amountPaisa} else 0 end), 0)`,
      out: sql<number>`coalesce(sum(case when ${ledgerEntries.type} != 'income' then ${ledgerEntries.amountPaisa} else 0 end), 0)`,
    })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.fundId, fund.id),
        sql`(${ledgerEntries.transferGroupId} is null or ${ledgerEntries.transferGroupId} not like 'pending:%')`,
      ),
    );
  const income = Number(row?.income ?? 0);
  const out = Number(row?.out ?? 0);
  return fund.openingBalancePaisa + income - out;
}

export interface PostExpenseInput {
  branchId: number;
  fund: FundRow;
  /** Current balance in paisa (from getFundBalance). */
  balancePaisa: number;
  purpose: ExpensePurpose;
  amountPaisa: number;
  category: string;
  description: string;
  referenceType: string;
  referenceId?: number;
  date?: Date;
  hijriDate?: string | null;
  createdById?: number | null;
}

/**
 * Post one audited ledger expense. Checks fund-rules FIRST (purpose +
 * balance); on rejection throws FundRuleError and writes nothing.
 * Returns the new ledger entry id.
 */
export async function postLedgerExpense(
  db: Db,
  input: PostExpenseInput,
): Promise<{ entryId: number; newBalancePaisa: number }> {
  const rule = canExpenseFromFund(input.fund.code, input.purpose);
  if (!rule.allowed) {
    throw new FundRuleError(URDU_REJECTIONS[input.purpose] ?? rule.reason);
  }
  if (input.amountPaisa <= 0) {
    throw new FundRuleError("رقم صفر سے زیادہ ہونی چاہیے۔");
  }
  if (!hasSufficientBalance(input.balancePaisa, input.amountPaisa)) {
    throw new FundRuleError(URDU_REJECTIONS["insufficient-balance"]);
  }
  const [row] = await db
    .insert(ledgerEntries)
    .values({
      branchId: input.branchId,
      fundId: input.fund.id,
      type: "expense",
      amountPaisa: input.amountPaisa,
      category: input.category,
      description: input.description,
      referenceType: input.referenceType,
      referenceId: input.referenceId ?? null,
      date: input.date ?? new Date(),
      hijriDate: input.hijriDate ?? null,
      createdById: input.createdById ?? null,
    })
    .returning({ id: ledgerEntries.id });
  return { entryId: row.id, newBalancePaisa: input.balancePaisa - input.amountPaisa };
}

// ===========================================================================
// Money module (module B) — fund balances, ledger list, entries, transfers.
// Built on the helpers above; transfer legs follow the codebase convention
// (masjid.ts): OUT leg type "expense", IN leg type "income", both with
// category "transfer" and one shared transferGroupId, so opening + income
// − expense stays the balance everywhere.
// ===========================================================================

/** Drizzle transaction type, inferred from Db so services stay testable. */
export type DbTx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Roles allowed to see / write money data. Ustad is NEVER allowed. */
export const FINANCE_ROLES = ["muhtamim", "nazim", "accountant"] as const;

/**
 * Transfer-approval encoding (spec §4.5 is a SPEC GAP — decided here).
 * The schema has NO transfers table, so a transfer lives as TWO ledger
 * rows (expense leg out, income leg in) linked by `transferGroupId`.
 * A transfer requested by an Accountant starts PENDING: its
 * transferGroupId is prefixed `pending:<uuid>` and the rows are EXCLUDED
 * from every balance until a Nazim (or Muhtamim) approves — approval
 * strips the prefix, which is the status field the Nazim-role action
 * sets. A transfer requested BY a Nazim/Muhtamim is approved at creation.
 * Pending transfers can be cancelled (rows deleted — they never touched
 * a balance). A future migration should add a real `transfers` table
 * with a status column; the service API already hides the encoding.
 */
export const PENDING_PREFIX = "pending:";

export function isPendingGroupId(groupId: string | null | undefined): boolean {
  return !!groupId && groupId.startsWith(PENDING_PREFIX);
}

function stripPendingPrefix(groupId: string): string {
  return groupId.startsWith(PENDING_PREFIX) ? groupId.slice(PENDING_PREFIX.length) : groupId;
}

/** Extra Urdu rejection messages (spec §4) beyond module D's URDU_REJECTIONS. */
export const TRANSFER_REJECTIONS = {
  zakatTransferOut: "زکوٰۃ فنڈ سے کوئی رقم منتقل نہیں ہو سکتی۔",
  zakatTransferIn: "زکوٰۃ فنڈ میں رقم منتقل نہیں ہو سکتی۔",
  madrasaMasjidMix: "مدرسہ اور مسجد کے فنڈز کبھی آپس میں نہیں مل سکتے۔",
  masjidSeparate: "مسجد کے فنڈز آپس میں الگ الگ رہتے ہیں۔",
  sameFund: "ایک ہی فنڈ میں منتقلی نہیں ہو سکتی۔",
  tameerOnly: "تعمیر کے فنڈ سے صرف تعمیر کا خرچ ہو سکتا ہے۔",
  madrasaToMasjidExpense: "مدرسہ کے فنڈ سے مسجد کا خرچ نہیں ہو سکتا۔",
  fundNotFound: "فنڈ نہیں ملا۔",
  invalidAmount: "رقم صفر سے زیادہ ہونی چاہیے۔",
  approveOnlyNazim: "منتقلی کی منظوری صرف ناظم (یا مہتمم) دے سکتا ہے۔",
  transferNotFound: "منتقلی نہیں ملی۔",
  transferNotPending: "یہ منتقلی پہلے ہی منظور ہو چکی ہے۔",
} as const;

/** Urdu expense purpose list — defined in fund-rules.ts (client-safe), re-exported here. */
export { EXPENSE_PURPOSES, PURPOSE_LABEL_UR } from "./fund-rules";

/** Map a fund-rules expense denial to the exact Urdu message (spec §4). */
export function urduExpenseRejection(fundCode: FundCode, purpose: ExpensePurpose): string {
  if (isZakatFund(fundCode)) {
    switch (purpose) {
      case "salary":
        return URDU_REJECTIONS.salary;
      case "general-transfer":
        return URDU_REJECTIONS["general-transfer"];
      case "masjid":
        return URDU_REJECTIONS.masjid;
      case "electricity":
        return URDU_REJECTIONS.electricity;
      case "construction":
        return URDU_REJECTIONS.construction;
      default:
        return URDU_REJECTIONS.general;
    }
  }
  if (fundCode === "tameerat" || fundCode === "masjid_tameer") {
    if (purpose === "salary") return URDU_REJECTIONS["tameer-salary"];
    if (purpose === "electricity") return URDU_REJECTIONS["tameer-electricity"];
    return TRANSFER_REJECTIONS.tameerOnly;
  }
  if (purpose === "masjid") return TRANSFER_REJECTIONS.madrasaToMasjidExpense;
  return URDU_REJECTIONS.general;
}

/** Map a fund-rules transfer denial to the exact Urdu message (spec §4). */
export function urduTransferRejection(from: FundCode, to: FundCode): string {
  if (from === to) return TRANSFER_REJECTIONS.sameFund;
  if (isZakatFund(from)) {
    if (to === "umoomi") return URDU_REJECTIONS["general-transfer"];
    return TRANSFER_REJECTIONS.zakatTransferOut;
  }
  if (isZakatFund(to)) return TRANSFER_REJECTIONS.zakatTransferIn;
  if (isMadrasaFund(from) !== isMadrasaFund(to)) return TRANSFER_REJECTIONS.madrasaMasjidMix;
  if (isMasjidFund(from) && isMasjidFund(to)) return TRANSFER_REJECTIONS.masjidSeparate;
  return TRANSFER_REJECTIONS.madrasaMasjidMix;
}

export interface FundBalance {
  fundId: number;
  code: FundCode;
  kind: "madrasa" | "masjid";
  nameUr: string;
  nameEn: string;
  isZakat: boolean;
  openingBalancePaisa: number;
  incomePaisa: number;
  expensePaisa: number;
  /** opening + income − expense (pending transfers excluded). Never negative. */
  balancePaisa: number;
}

export interface LedgerListRow {
  id: number;
  fundId: number;
  fundCode: FundCode;
  fundNameUr: string;
  type: "income" | "expense" | "transfer";
  /** Transfer legs only: "in" = money into this fund, "out" = money out. */
  direction: "in" | "out" | null;
  amountPaisa: number;
  category: string | null;
  description: string | null;
  referenceType: string | null;
  referenceId: number | null;
  transferGroupId: string | null;
  /** "pending" while awaiting Nazim approval, "approved" once live. */
  transferStatus: "pending" | "approved" | null;
  date: Date;
  hijriDate: string | null;
  createdById: number | null;
  createdAt: Date;
}

export interface PendingTransfer {
  groupId: string;
  fromFundId: number;
  fromFundNameUr: string;
  toFundId: number;
  toFundNameUr: string;
  amountPaisa: number;
  description: string | null;
  date: Date;
  requestedById: number | null;
}

/** All funds of a branch, full rows. */
export async function listFunds(db: DbTx, branchId: number) {
  return db.select().from(funds).where(eq(funds.branchId, branchId)).orderBy(asc(funds.id));
}

async function getFundByIdOrThrow(
  db: DbTx,
  branchId: number,
  fundId: number,
): Promise<typeof funds.$inferSelect> {
  const [fund] = await db
    .select()
    .from(funds)
    .where(and(eq(funds.id, fundId), eq(funds.branchId, branchId)))
    .limit(1);
  if (!fund) throw new FundRuleError(TRANSFER_REJECTIONS.fundNotFound);
  return fund;
}

/**
 * Per-fund balances for a branch. Pending transfers are EXCLUDED — they
 * only move money once a Nazim approves. Madrasa and masjid funds are
 * returned together; callers MUST render them in separate sections
 * (spec §4.4 — masjid money never enters a madrasa total).
 */
export async function getFundBalances(db: DbTx, branchId: number): Promise<FundBalance[]> {
  const fundRows = await listFunds(db, branchId);
  const entryRows = await db
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.branchId, branchId));
  return fundRows.map((fund) => {
    const entries = entryRows
      .filter((e) => e.fundId === fund.id)
      .map((e) => ({
        fundId: e.fundId,
        type: e.type,
        amountPaisa: e.amountPaisa,
        transferGroupId: e.transferGroupId,
      }));
    const balance = computeFundBalance(fund.openingBalancePaisa, entries, fund.id);
    let income = 0;
    let expense = 0;
    for (const e of entries) {
      if (e.transferGroupId?.startsWith(PENDING_PREFIX)) continue;
      if (e.type === "income") income += e.amountPaisa;
      else expense += e.amountPaisa;
    }
    return {
      fundId: fund.id,
      code: fund.code as FundCode,
      kind: fund.kind as "madrasa" | "masjid",
      nameUr: fund.nameUr,
      nameEn: fund.nameEn,
      isZakat: fund.isZakat,
      openingBalancePaisa: fund.openingBalancePaisa,
      incomePaisa: income,
      expensePaisa: expense,
      balancePaisa: balance,
    };
  });
}

/** Current balance of one fund (derived, pending transfers excluded). */
export async function getFundBalanceById(db: DbTx, branchId: number, fundId: number): Promise<number> {
  const balances = await getFundBalances(db, branchId);
  const row = balances.find((b) => b.fundId === fundId);
  if (!row) throw new FundRuleError(TRANSFER_REJECTIONS.fundNotFound);
  return row.balancePaisa;
}

export interface LedgerFilters {
  fundId?: number;
  type?: "income" | "expense" | "transfer";
  from?: Date;
  to?: Date;
  limit?: number;
}

export async function listLedgerEntries(
  db: DbTx,
  branchId: number,
  filters: LedgerFilters = {},
): Promise<LedgerListRow[]> {
  const conditions = [eq(ledgerEntries.branchId, branchId)];
  if (filters.fundId) conditions.push(eq(ledgerEntries.fundId, filters.fundId));
  if (filters.type) {
    // A transfer shows as its two legs (expense out + income in), both
    // sharing a transferGroupId — filter on the group, not the leg type.
    if (filters.type === "transfer") {
      conditions.push(sql`${ledgerEntries.transferGroupId} is not null`);
    } else {
      // Plain income/expense only — transfer legs are excluded here.
      conditions.push(eq(ledgerEntries.type, filters.type));
      conditions.push(sql`${ledgerEntries.transferGroupId} is null`);
    }
  }
  if (filters.from) conditions.push(gte(ledgerEntries.date, filters.from));
  if (filters.to) conditions.push(lte(ledgerEntries.date, filters.to));
  const rows = await db
    .select()
    .from(ledgerEntries)
    .where(and(...conditions))
    .orderBy(desc(ledgerEntries.date), desc(ledgerEntries.id))
    .limit(filters.limit ?? 200);
  const fundRows = await listFunds(db, branchId);
  const fundMap = new Map(fundRows.map((f) => [f.id, f]));
  return rows.map((r) => {
    const fund = fundMap.get(r.fundId);
    const isTransferLeg = !!r.transferGroupId;
    return {
      id: r.id,
      fundId: r.fundId,
      fundCode: (fund?.code ?? "umoomi") as FundCode,
      fundNameUr: fund?.nameUr ?? "—",
      type: isTransferLeg ? "transfer" : r.type,
      direction: isTransferLeg ? (r.type === "income" ? "in" : "out") : null,
      amountPaisa: r.amountPaisa,
      category: r.category,
      description: r.description,
      referenceType: r.referenceType,
      referenceId: r.referenceId,
      transferGroupId: r.transferGroupId ? stripPendingPrefix(r.transferGroupId) : null,
      transferStatus: r.transferGroupId
        ? isPendingGroupId(r.transferGroupId)
          ? "pending"
          : "approved"
        : null,
      date: r.date,
      hijriDate: r.hijriDate,
      createdById: r.createdById,
      createdAt: r.createdAt,
    };
  });
}

/** Low-level insert used by receipts / fees / payroll — the caller has already run the fund rules. */
export async function insertLedgerEntry(
  tx: DbTx,
  input: {
    branchId: number;
    fundId: number;
    type: "income" | "expense" | "transfer";
    amountPaisa: number;
    category?: string | null;
    description?: string | null;
    referenceType?: string | null;
    referenceId?: number | null;
    transferGroupId?: string | null;
    date?: Date;
    hijriDate?: string | null;
    createdById?: number | null;
  },
): Promise<typeof ledgerEntries.$inferSelect> {
  const [row] = await tx
    .insert(ledgerEntries)
    .values({
      branchId: input.branchId,
      fundId: input.fundId,
      type: input.type,
      amountPaisa: input.amountPaisa,
      category: input.category ?? null,
      description: input.description ?? null,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      transferGroupId: input.transferGroupId ?? null,
      date: input.date ?? new Date(),
      hijriDate: input.hijriDate ?? null,
      createdById: input.createdById ?? null,
    })
    .returning();
  return row;
}

export interface CreateEntryInput {
  fundId: number;
  type: "income" | "expense";
  amountPaisa: number;
  /** Expense purpose — required for expenses, drives the zakat lock. */
  purpose?: ExpensePurpose;
  description?: string;
  date?: Date;
  hijriDate?: string;
}

/**
 * Create a ledger income/expense entry. Runs fund-rules FIRST:
 * expense purpose vs fund, then the never-negative check. Rejections
 * throw FundRuleError (Urdu) and write NOTHING.
 */
export async function createLedgerEntry(
  db: Db = getDb(),
  user: CurrentUser,
  input: CreateEntryInput,
): Promise<typeof ledgerEntries.$inferSelect> {
  if (!Number.isInteger(input.amountPaisa) || input.amountPaisa <= 0) {
    throw new FundRuleError(TRANSFER_REJECTIONS.invalidAmount);
  }
  const fund = await getFundByIdOrThrow(db, user.branchId, input.fundId);
  const fundCode = fund.code as FundCode;

  if (input.type === "expense") {
    const purpose: ExpensePurpose = input.purpose ?? "general";
    const rule = canExpenseFromFund(fundCode, purpose);
    if (!rule.allowed) {
      throw new FundRuleError(urduExpenseRejection(fundCode, purpose));
    }
    const balance = await getFundBalanceById(db, user.branchId, fund.id);
    if (!hasSufficientBalance(balance, input.amountPaisa)) {
      throw new FundRuleError(URDU_REJECTIONS.negative);
    }
  }

  const [row] = await db
    .insert(ledgerEntries)
    .values({
      branchId: user.branchId,
      fundId: fund.id,
      type: input.type,
      amountPaisa: input.amountPaisa,
      category: input.type === "expense" ? (input.purpose ?? "general") : "donation",
      description: input.description?.trim() || null,
      date: input.date ?? new Date(),
      hijriDate: input.hijriDate?.trim() || null,
      createdById: user.id,
    })
    .returning();
  return row;
}

export interface TransferInput {
  fromFundId: number;
  toFundId: number;
  amountPaisa: number;
  description?: string;
  date?: Date;
  hijriDate?: string;
}

/**
 * Request a transfer between two funds. Rules run FIRST (canTransfer +
 * never-negative on the source). The transfer is created PENDING unless
 * the requester is the Nazim (or Muhtamim) — then it is approved at
 * creation. Pending transfers move NO money until approved.
 */
export async function requestTransfer(
  db: Db = getDb(),
  user: CurrentUser,
  input: TransferInput,
): Promise<{ groupId: string; status: "pending" | "approved"; amountPaisa: number }> {
  if (!Number.isInteger(input.amountPaisa) || input.amountPaisa <= 0) {
    throw new FundRuleError(TRANSFER_REJECTIONS.invalidAmount);
  }
  if (input.fromFundId === input.toFundId) {
    throw new FundRuleError(TRANSFER_REJECTIONS.sameFund);
  }
  const fromFund = await getFundByIdOrThrow(db, user.branchId, input.fromFundId);
  const toFund = await getFundByIdOrThrow(db, user.branchId, input.toFundId);
  const fromCode = fromFund.code as FundCode;
  const toCode = toFund.code as FundCode;

  const rule = canTransfer(fromCode, toCode);
  if (!rule.allowed) {
    throw new FundRuleError(urduTransferRejection(fromCode, toCode));
  }
  const balance = await getFundBalanceById(db, user.branchId, fromFund.id);
  if (!hasSufficientBalance(balance, input.amountPaisa)) {
    throw new FundRuleError(URDU_REJECTIONS.negative);
  }

  const autoApprove = user.role === "nazim" || user.role === "muhtamim";
  const groupId = randomUUID();
  const storedGroupId = autoApprove ? groupId : `${PENDING_PREFIX}${groupId}`;
  const date = input.date ?? new Date();
  const description = input.description?.trim() || null;
  const legDescription =
    description ?? `منتقلی — ${fromFund.nameUr} سے ${toFund.nameUr}`;

  await db.transaction(async (tx) => {
    await insertLedgerEntry(tx, {
      branchId: user.branchId,
      fundId: fromFund.id,
      type: "expense",
      amountPaisa: input.amountPaisa,
      category: "transfer",
      description: legDescription,
      referenceType: "transfer",
      transferGroupId: storedGroupId,
      date,
      hijriDate: input.hijriDate?.trim() || null,
      createdById: user.id,
    });
    await insertLedgerEntry(tx, {
      branchId: user.branchId,
      fundId: toFund.id,
      type: "income",
      amountPaisa: input.amountPaisa,
      category: "transfer",
      description: legDescription,
      referenceType: "transfer",
      transferGroupId: storedGroupId,
      date,
      hijriDate: input.hijriDate?.trim() || null,
      createdById: user.id,
    });
  });

  return { groupId, status: autoApprove ? "approved" : "pending", amountPaisa: input.amountPaisa };
}

/** Pending transfers awaiting Nazim approval (branch-scoped). */
export async function listPendingTransfers(db: DbTx, branchId: number): Promise<PendingTransfer[]> {
  const rows = await db
    .select()
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.branchId, branchId),
        sql`${ledgerEntries.transferGroupId} like 'pending:%'`,
      ),
    )
    .orderBy(desc(ledgerEntries.date), desc(ledgerEntries.id));
  const fundRows = await listFunds(db, branchId);
  const fundMap = new Map(fundRows.map((f) => [f.id, f]));
  const byGroup = new Map<string, (typeof ledgerEntries.$inferSelect)[]>();
  for (const r of rows) {
    const list = byGroup.get(r.transferGroupId!) ?? [];
    list.push(r);
    byGroup.set(r.transferGroupId!, list);
  }
  const out: PendingTransfer[] = [];
  for (const [groupId, list] of byGroup) {
    list.sort((a, b) => a.id - b.id);
    const outRow = list.find((r) => r.type === "expense");
    const inRow = list.find((r) => r.type === "income");
    if (!outRow || !inRow) continue;
    out.push({
      groupId: stripPendingPrefix(groupId),
      fromFundId: outRow.fundId,
      fromFundNameUr: fundMap.get(outRow.fundId)?.nameUr ?? "—",
      toFundId: inRow.fundId,
      toFundNameUr: fundMap.get(inRow.fundId)?.nameUr ?? "—",
      amountPaisa: outRow.amountPaisa,
      description: outRow.description,
      date: outRow.date,
      requestedById: outRow.createdById,
    });
  }
  return out;
}

/**
 * Approve a pending transfer — Nazim-role action (Muhtamim may also
 * approve). Re-checks the rules + source balance at approval time, then
 * strips the pending prefix so the rows count in balances.
 */
export async function approveTransfer(
  db: Db = getDb(),
  user: CurrentUser,
  groupId: string,
): Promise<{ groupId: string; status: "approved" }> {
  if (user.role !== "nazim" && user.role !== "muhtamim") {
    throw new FundRuleError(TRANSFER_REJECTIONS.approveOnlyNazim);
  }
  const pendingGroupId = `${PENDING_PREFIX}${groupId}`;
  const rows = await db
    .select()
    .from(ledgerEntries)
    .where(
      and(eq(ledgerEntries.branchId, user.branchId), eq(ledgerEntries.transferGroupId, pendingGroupId)),
    )
    .orderBy(asc(ledgerEntries.id));
  if (rows.length === 0) {
    const existing = await db
      .select({ id: ledgerEntries.id })
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.branchId, user.branchId), eq(ledgerEntries.transferGroupId, groupId)))
      .limit(1);
    if (existing.length > 0) throw new FundRuleError(TRANSFER_REJECTIONS.transferNotPending);
    throw new FundRuleError(TRANSFER_REJECTIONS.transferNotFound);
  }
  const outRow = rows.find((r) => r.type === "expense");
  const inRow = rows.find((r) => r.type === "income");
  if (!outRow || !inRow) throw new FundRuleError(TRANSFER_REJECTIONS.transferNotFound);
  const [fromFund, toFund] = await Promise.all([
    getFundByIdOrThrow(db, user.branchId, outRow.fundId),
    getFundByIdOrThrow(db, user.branchId, inRow.fundId),
  ]);
  const rule = canTransfer(fromFund.code as FundCode, toFund.code as FundCode);
  if (!rule.allowed) {
    throw new FundRuleError(urduTransferRejection(fromFund.code as FundCode, toFund.code as FundCode));
  }
  const balance = await getFundBalanceById(db, user.branchId, fromFund.id);
  if (!hasSufficientBalance(balance, outRow.amountPaisa)) {
    throw new FundRuleError(URDU_REJECTIONS.negative);
  }
  await db
    .update(ledgerEntries)
    .set({ transferGroupId: groupId })
    .where(
      and(eq(ledgerEntries.branchId, user.branchId), eq(ledgerEntries.transferGroupId, pendingGroupId)),
    );
  return { groupId, status: "approved" };
}

/**
 * Cancel a pending transfer — Nazim/Muhtamim only. The pending rows are
 * deleted; they never touched a balance, so this is discarding a draft,
 * not erasing history.
 */
export async function cancelTransfer(
  db: Db = getDb(),
  user: CurrentUser,
  groupId: string,
): Promise<{ groupId: string; status: "cancelled" }> {
  if (user.role !== "nazim" && user.role !== "muhtamim") {
    throw new FundRuleError(TRANSFER_REJECTIONS.approveOnlyNazim);
  }
  const pendingGroupId = `${PENDING_PREFIX}${groupId}`;
  const deleted = await db
    .delete(ledgerEntries)
    .where(
      and(eq(ledgerEntries.branchId, user.branchId), eq(ledgerEntries.transferGroupId, pendingGroupId)),
    )
    .returning({ id: ledgerEntries.id });
  if (deleted.length === 0) throw new FundRuleError(TRANSFER_REJECTIONS.transferNotFound);
  return { groupId, status: "cancelled" };
}
