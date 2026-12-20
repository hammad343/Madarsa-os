/**
 * receipts.ts — numbered receipts (Money module).
 *
 * One receipt = one fund, one donor (optional — walk-in cash donors may
 * be unnamed), one ledger income entry, written in the SAME transaction.
 * Numbers are per branch + series (ZKT/SDQ/FTR/TMR/GEN, MSJ for masjid),
 * allocated from `receipt_counters` inside the transaction so two
 * simultaneous receipts never collide (same select-then-bump pattern as
 * the masjid module). Serial format: `ZKT-0001`.
 *
 * NOTE on spec §4 #4 ("zakat → masjid receipt REJECT"): a receipt is
 * income INTO a fund — it has no source fund, so there is no
 * "paid from zakat" receipt to reject here. The zakat→masjid lock is
 * enforced on the paths that DO have a source fund: transfers and
 * expenses (see ledger.ts). A masjid receipt is a donation into a
 * masjid fund, which is allowed.
 *
 * WhatsApp is ONE-TAP wa.me links only — the app never auto-sends
 * (spec §8). `whatsappSent` just records that the user tapped share.
 */
import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { donors, funds, receiptCounters, receipts, settings } from "@/db/schema";
import type { CurrentUser } from "./auth";
import { formatRs } from "./format";
import { FundRuleError, insertLedgerEntry, type DbTx } from "./ledger";
import { SERIES_BY_FUND, formatSerial, type FundCode, type ReceiptSeries } from "./fund-rules";
import { normalizePkPhone, waMeLink } from "./madrasa-helpers";

/** Series constants + serial formatting live in fund-rules.ts (client-safe) — re-exported here. */
export { SERIES_BY_FUND, SERIES_LABEL_UR, formatSerial, type ReceiptSeries } from "./fund-rules";

/**
 * Pakistani phone → wa.me international format, and one-tap wa.me links.
 * Canonical implementations live in madrasa-helpers.ts — these are
 * aliases so existing importers (donors.ts, receipt routes/pages, tests)
 * keep working unchanged.
 */
export const normalizeWaPhone = normalizePkPhone;
export const whatsAppLink = waMeLink;

/**
 * Allocate the next number in a branch+series, inside the caller's
 * transaction. First receipt in a series creates the counter row.
 * NOTE: select-then-bump (same as the masjid module) — safe under
 * Postgres row locking on the counter row; the unique index on
 * (branch, series, number) is the backstop.
 */
export async function allocateReceiptNumber(
  tx: DbTx,
  branchId: number,
  series: ReceiptSeries,
): Promise<number> {
  const rows = await tx
    .select()
    .from(receiptCounters)
    .where(and(eq(receiptCounters.branchId, branchId), eq(receiptCounters.series, series)))
    .limit(1);
  if (rows.length === 0) {
    await tx.insert(receiptCounters).values({ branchId, series, lastNumber: 1 });
    return 1;
  }
  const next = rows[0].lastNumber + 1;
  await tx
    .update(receiptCounters)
    .set({ lastNumber: next })
    .where(eq(receiptCounters.id, rows[0].id));
  return next;
}

export interface CreateReceiptInput {
  fundId: number;
  /** Existing donor (from the directory). */
  donorId?: number | null;
  /** New donor name — find-or-create in the branch (masjid pattern). */
  donorName?: string;
  donorPhone?: string;
  amountPaisa: number;
  paymentMethod?: "cash" | "jazzcash" | "easypaisa" | "bank";
  receivedDate?: Date;
  /** Hijri date as displayed, e.g. "15 رجب 1447" — display-only text. */
  hijriDate?: string;
  remarks?: string;
}

export interface CreatedReceipt {
  receiptId: number;
  serial: string;
  number: number;
  series: ReceiptSeries;
  amountPaisa: number;
}

export interface IssueReceiptInput {
  fundId: number;
  /** Existing donor (from the directory). */
  donorId?: number | null;
  /** New donor name — find-or-create in the branch (masjid pattern). */
  donorName?: string;
  donorPhone?: string;
  amountPaisa: number;
  paymentMethod?: "cash" | "jazzcash" | "easypaisa" | "bank";
  receivedDate?: Date;
  /** Hijri date as displayed, e.g. "15 رجب 1447" — display-only text. */
  hijriDate?: string;
  remarks?: string;
  /**
   * Ledger-entry overrides. Default (plain donation receipt): category
   * "receipt", referenceType "receipt", referenceId = the new receipt's
   * id, description `رسید <serial>`. Fee payments override all four so
   * the income lands as a fee payment (referenceType "fee_payment",
   * referenceId = the fee_payments row) — see fees.ts. Masjid receipts
   * override category + description (which names the serial) — see
   * masjid.ts. A description may be a function of the allocated serial.
   */
  ledgerCategory?: string;
  ledgerReferenceType?: string;
  ledgerReferenceId?: number;
  ledgerDescription?: string | ((serial: string) => string);
}

/**
 * Issue ONE receipt inside the caller's transaction: allocate the next
 * number in the branch+series from `receipt_counters`, insert the
 * `receipts` row, and insert the matching ledger INCOME entry. This is
 * the canonical issuer — every receipt in the app (donations, fee
 * payments) goes through here so numbering and the ledger can never
 * drift apart. Rejections throw FundRuleError (Urdu) and write NOTHING
 * (the caller's transaction rolls back).
 */
export async function issueReceiptInTx(
  tx: DbTx,
  user: CurrentUser,
  input: IssueReceiptInput,
): Promise<CreatedReceipt> {
  if (!Number.isInteger(input.amountPaisa) || input.amountPaisa <= 0) {
    throw new FundRuleError("رقم صفر سے زیادہ ہونی چاہیے۔");
  }
  const [fund] = await tx
    .select()
    .from(funds)
    .where(and(eq(funds.id, input.fundId), eq(funds.branchId, user.branchId)))
    .limit(1);
  if (!fund) throw new FundRuleError("فنڈ نہیں ملا۔");
  const series = SERIES_BY_FUND[fund.code as FundCode];

  let donorId: number | null = input.donorId ?? null;
  if (donorId !== null) {
    const [donor] = await tx
      .select({ id: donors.id })
      .from(donors)
      .where(and(eq(donors.id, donorId), eq(donors.branchId, user.branchId)))
      .limit(1);
    if (!donor) throw new FundRuleError("عطیہ دہندہ نہیں ملا۔");
  }

  const donorName = input.donorName?.trim() || null;
  if (donorId === null && donorName) {
    const [existing] = await tx
      .select({ id: donors.id })
      .from(donors)
      .where(and(eq(donors.branchId, user.branchId), eq(donors.name, donorName)))
      .limit(1);
    if (existing) {
      donorId = existing.id;
    } else {
      const [created] = await tx
        .insert(donors)
        .values({
          branchId: user.branchId,
          name: donorName,
          phone: input.donorPhone?.trim() || null,
        })
        .returning({ id: donors.id });
      donorId = created.id;
    }
  }

  const number = await allocateReceiptNumber(tx, user.branchId, series);
  const serial = formatSerial(series, number);
  const receivedDate = input.receivedDate ?? new Date();
  const [receipt] = await tx
    .insert(receipts)
    .values({
      branchId: user.branchId,
      fundId: fund.id,
      donorId,
      series,
      number,
      serial,
      amountPaisa: input.amountPaisa,
      paymentMethod: input.paymentMethod ?? "cash",
      receivedDate,
      hijriDate: input.hijriDate?.trim() || null,
      remarks: input.remarks?.trim() || null,
      createdById: user.id,
    })
    .returning({ id: receipts.id });

  await insertLedgerEntry(tx, {
    branchId: user.branchId,
    fundId: fund.id,
    type: "income",
    amountPaisa: input.amountPaisa,
    category: input.ledgerCategory ?? "receipt",
    description:
      typeof input.ledgerDescription === "function"
        ? input.ledgerDescription(serial)
        : (input.ledgerDescription ?? `رسید ${serial}${donorName ? ` — ${donorName}` : ""}`),
    referenceType: input.ledgerReferenceType ?? "receipt",
    referenceId: input.ledgerReferenceId ?? receipt.id,
    date: receivedDate,
    hijriDate: input.hijriDate?.trim() || null,
    createdById: user.id,
  });

  return { receiptId: receipt.id, serial, number, series, amountPaisa: input.amountPaisa };
}

/**
 * Create a receipt + its matching ledger income entry, atomically.
 * Thin wrapper over issueReceiptInTx in its own transaction. Rejections
 * (bad fund, bad amount, donor from another branch) throw FundRuleError
 * (Urdu) and write NOTHING.
 */
export async function createReceipt(
  db: Db = getDb(),
  user: CurrentUser,
  input: CreateReceiptInput,
): Promise<CreatedReceipt> {
  return db.transaction(async (tx) => issueReceiptInTx(tx, user, input));
}

export interface ReceiptListRow {
  id: number;
  serial: string;
  series: ReceiptSeries;
  number: number;
  fundId: number;
  fundNameUr: string;
  donorId: number | null;
  donorName: string | null;
  amountPaisa: number;
  paymentMethod: string;
  receivedDate: Date;
  hijriDate: string | null;
  remarks: string | null;
  whatsappSent: boolean;
}

export interface ReceiptFilters {
  fundId?: number;
  series?: ReceiptSeries;
  donorId?: number;
  from?: Date;
  to?: Date;
  limit?: number;
}

export async function listReceipts(
  db: DbTx,
  branchId: number,
  filters: ReceiptFilters = {},
): Promise<ReceiptListRow[]> {
  const conditions: SQL[] = [eq(receipts.branchId, branchId)];
  if (filters.fundId) conditions.push(eq(receipts.fundId, filters.fundId));
  if (filters.series) conditions.push(eq(receipts.series, filters.series));
  if (filters.donorId) conditions.push(eq(receipts.donorId, filters.donorId));
  if (filters.from) conditions.push(gte(receipts.receivedDate, filters.from));
  if (filters.to) conditions.push(lte(receipts.receivedDate, filters.to));
  const rows = await db
    .select()
    .from(receipts)
    .where(and(...conditions))
    .orderBy(desc(receipts.receivedDate), desc(receipts.id))
    .limit(filters.limit ?? 200);
  const [fundRows, donorRows] = await Promise.all([
    db.select().from(funds).where(eq(funds.branchId, branchId)),
    db.select().from(donors).where(eq(donors.branchId, branchId)),
  ]);
  const fundMap = new Map(fundRows.map((f) => [f.id, f]));
  const donorMap = new Map(donorRows.map((d) => [d.id, d]));
  return rows.map((r) => ({
    id: r.id,
    serial: r.serial,
    series: r.series as ReceiptSeries,
    number: r.number,
    fundId: r.fundId,
    fundNameUr: fundMap.get(r.fundId)?.nameUr ?? "—",
    donorId: r.donorId,
    donorName: r.donorId ? (donorMap.get(r.donorId)?.name ?? null) : null,
    amountPaisa: r.amountPaisa,
    paymentMethod: r.paymentMethod,
    receivedDate: r.receivedDate,
    hijriDate: r.hijriDate,
    remarks: r.remarks,
    whatsappSent: r.whatsappSent,
  }));
}

export interface ReceiptDetail extends ReceiptListRow {
  madrasaName: string;
  createdById: number | null;
}

export async function getReceiptDetail(
  db: DbTx,
  branchId: number,
  receiptId: number,
): Promise<ReceiptDetail | null> {
  const [row] = await db
    .select()
    .from(receipts)
    .where(and(eq(receipts.id, receiptId), eq(receipts.branchId, branchId)))
    .limit(1);
  if (!row) return null;
  const [fundRows, donorRows, settingsRows] = await Promise.all([
    db.select().from(funds).where(eq(funds.branchId, branchId)),
    row.donorId
      ? db.select().from(donors).where(eq(donors.id, row.donorId)).limit(1)
      : Promise.resolve([]),
    db.select().from(settings).where(eq(settings.branchId, branchId)).limit(1),
  ]);
  const fund = fundRows.find((f) => f.id === row.fundId);
  return {
    id: row.id,
    serial: row.serial,
    series: row.series as ReceiptSeries,
    number: row.number,
    fundId: row.fundId,
    fundNameUr: fund?.nameUr ?? "—",
    donorId: row.donorId,
    donorName: donorRows[0]?.name ?? null,
    amountPaisa: row.amountPaisa,
    paymentMethod: row.paymentMethod,
    receivedDate: row.receivedDate,
    hijriDate: row.hijriDate,
    remarks: row.remarks,
    whatsappSent: row.whatsappSent,
    madrasaName: settingsRows[0]?.madrasaName ?? "مدرسہ",
    createdById: row.createdById,
  };
}

/** Mark a receipt as shared via WhatsApp (records the tap — no auto-send). */
export async function markReceiptShared(
  db: Db = getDb(),
  user: CurrentUser,
  receiptId: number,
): Promise<void> {
  const updated = await db
    .update(receipts)
    .set({ whatsappSent: true })
    .where(and(eq(receipts.id, receiptId), eq(receipts.branchId, user.branchId)))
    .returning({ id: receipts.id });
  if (updated.length === 0) throw new FundRuleError("رسید نہیں ملی۔");
}

/** Receipt share text (Urdu) for wa.me / print. */
export function buildReceiptText(input: {
  madrasaName: string;
  serial: string;
  receivedDate: Date;
  hijriDate: string | null;
  donorName: string | null;
  fundNameUr: string;
  amountPaisa: number;
}): string {
  const gregorian = input.receivedDate.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const lines = [
    `مدرسہ: ${input.madrasaName}`,
    `رسید نمبر: ${input.serial}`,
    `تاریخ: ${gregorian}${input.hijriDate ? ` (${input.hijriDate})` : ""}`,
    `عطیہ دہندہ: ${input.donorName ?? "نامعلوم"}`,
    `فنڈ: ${input.fundNameUr}`,
    `رقم: ${formatRs(input.amountPaisa)}`,
    "جزاک اللہ خیراً — آپ کا عطیہ موصول ہوا۔",
  ];
  return lines.join("\n");
}

/** Donor's phone for a receipt (for the wa.me share button). */
export async function getDonorPhone(
  db: DbTx,
  branchId: number,
  donorId: number | null,
): Promise<string | null> {
  if (!donorId) return null;
  const [donor] = await db
    .select({ phone: donors.phone })
    .from(donors)
    .where(and(eq(donors.id, donorId), eq(donors.branchId, branchId)))
    .limit(1);
  return donor?.phone ?? null;
}

/** Next receipt number preview per series (for the create form hint). */
export async function nextReceiptNumbers(db: DbTx, branchId: number): Promise<Record<ReceiptSeries, number>> {
  const rows = await db
    .select()
    .from(receiptCounters)
    .where(eq(receiptCounters.branchId, branchId));
  const out: Record<ReceiptSeries, number> = {
    ZKT: 1,
    SDQ: 1,
    FTR: 1,
    TMR: 1,
    GEN: 1,
    MSJ: 1,
  };
  for (const r of rows) out[r.series as ReceiptSeries] = r.lastNumber + 1;
  return out;
}
