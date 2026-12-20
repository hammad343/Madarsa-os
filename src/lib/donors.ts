/**
 * donors.ts — donor CRM (Money module).
 *
 * Donor directory (name, phone, address), giving history (from receipts),
 * monthly statements (text + print + one-tap wa.me share), and pledges
 * (donor_pledges table). All queries are branch-scoped.
 *
 * Statements are Gregorian-month based (the receipts carry Gregorian
 * dates; Hijri dates are display-only text). A pledge is a commitment
 * to a fund — monthly or one-time, active / fulfilled / cancelled.
 */
import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { donorPledges, donors, funds, receipts, settings } from "@/db/schema";
import type { CurrentUser } from "./auth";
import { formatRs, monthNameUr } from "./format";
import { FundRuleError, type DbTx } from "./ledger";
import type { FundCode } from "./fund-rules";
import { whatsAppLink } from "./receipts";

export interface DonorSummary {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  totalGivenPaisa: number;
  receiptCount: number;
  lastDonationAt: Date | null;
  activePledgeCount: number;
}

export interface CreateDonorInput {
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
}

export async function createDonor(
  db: Db = getDb(),
  user: CurrentUser,
  input: CreateDonorInput,
): Promise<typeof donors.$inferSelect> {
  const name = input.name.trim();
  if (!name) throw new FundRuleError("عطیہ دہندہ کا نام ضروری ہے۔");
  const [row] = await db
    .insert(donors)
    .values({
      branchId: user.branchId,
      name,
      phone: input.phone?.trim() || null,
      address: input.address?.trim() || null,
      notes: input.notes?.trim() || null,
    })
    .returning();
  return row;
}

/** Donor directory with lifetime totals (from receipts) and pledge counts. */
export async function listDonors(db: DbTx, branchId: number): Promise<DonorSummary[]> {
  const [donorRows, receiptRows, pledgeRows] = await Promise.all([
    db.select().from(donors).where(eq(donors.branchId, branchId)).orderBy(asc(donors.name)),
    db.select().from(receipts).where(eq(receipts.branchId, branchId)),
    db.select().from(donorPledges).where(eq(donorPledges.branchId, branchId)),
  ]);
  return donorRows.map((d) => {
    const mine = receiptRows.filter((r) => r.donorId === d.id);
    const total = mine.reduce((s, r) => s + r.amountPaisa, 0);
    const last = mine.reduce<Date | null>((acc, r) => {
      const t = r.receivedDate instanceof Date ? r.receivedDate : new Date(r.receivedDate);
      return !acc || t > acc ? t : acc;
    }, null);
    return {
      id: d.id,
      name: d.name,
      phone: d.phone,
      address: d.address,
      notes: d.notes,
      totalGivenPaisa: total,
      receiptCount: mine.length,
      lastDonationAt: last,
      activePledgeCount: pledgeRows.filter((p) => p.donorId === d.id && p.status === "active").length,
    };
  });
}

export interface DonorReceiptRow {
  id: number;
  serial: string;
  fundNameUr: string;
  amountPaisa: number;
  receivedDate: Date;
  hijriDate: string | null;
}

export interface DonorPledgeRow {
  id: number;
  fundId: number;
  fundNameUr: string;
  amountPaisa: number;
  frequency: "monthly" | "one_time";
  dueDay: number | null;
  status: "active" | "fulfilled" | "cancelled";
  createdAt: Date;
}

export interface DonorDetail {
  donor: typeof donors.$inferSelect;
  totalGivenPaisa: number;
  receiptCount: number;
  receipts: DonorReceiptRow[];
  pledges: DonorPledgeRow[];
}

export async function getDonorDetail(
  db: DbTx,
  branchId: number,
  donorId: number,
): Promise<DonorDetail | null> {
  const [donor] = await db
    .select()
    .from(donors)
    .where(and(eq(donors.id, donorId), eq(donors.branchId, branchId)))
    .limit(1);
  if (!donor) return null;
  const [receiptRows, pledgeRows, fundRows] = await Promise.all([
    db
      .select()
      .from(receipts)
      .where(and(eq(receipts.donorId, donorId), eq(receipts.branchId, branchId)))
      .orderBy(desc(receipts.receivedDate), desc(receipts.id)),
    db
      .select()
      .from(donorPledges)
      .where(and(eq(donorPledges.donorId, donorId), eq(donorPledges.branchId, branchId)))
      .orderBy(desc(donorPledges.createdAt)),
    db.select().from(funds).where(eq(funds.branchId, branchId)),
  ]);
  const fundMap = new Map(fundRows.map((f) => [f.id, f]));
  return {
    donor,
    totalGivenPaisa: receiptRows.reduce((s, r) => s + r.amountPaisa, 0),
    receiptCount: receiptRows.length,
    receipts: receiptRows.map((r) => ({
      id: r.id,
      serial: r.serial,
      fundNameUr: fundMap.get(r.fundId)?.nameUr ?? "—",
      amountPaisa: r.amountPaisa,
      receivedDate: r.receivedDate,
      hijriDate: r.hijriDate,
    })),
    pledges: pledgeRows.map((p) => ({
      id: p.id,
      fundId: p.fundId,
      fundNameUr: fundMap.get(p.fundId)?.nameUr ?? "—",
      amountPaisa: p.amountPaisa,
      frequency: p.frequency,
      dueDay: p.dueDay,
      status: p.status,
      createdAt: p.createdAt,
    })),
  };
}

export interface CreatePledgeInput {
  donorId: number;
  fundId: number;
  amountPaisa: number;
  frequency?: "monthly" | "one_time";
  dueDay?: number | null;
}

export async function createPledge(
  db: Db = getDb(),
  user: CurrentUser,
  input: CreatePledgeInput,
): Promise<typeof donorPledges.$inferSelect> {
  if (!Number.isInteger(input.amountPaisa) || input.amountPaisa <= 0) {
    throw new FundRuleError("رقم صفر سے زیادہ ہونی چاہیے۔");
  }
  if (input.dueDay !== undefined && input.dueDay !== null) {
    if (!Number.isInteger(input.dueDay) || input.dueDay < 1 || input.dueDay > 31) {
      throw new FundRuleError("مہینے کی تاریخ 1 سے 31 کے درمیان ہونی چاہیے۔");
    }
  }
  const [donor] = await db
    .select({ id: donors.id })
    .from(donors)
    .where(and(eq(donors.id, input.donorId), eq(donors.branchId, user.branchId)))
    .limit(1);
  if (!donor) throw new FundRuleError("عطیہ دہندہ نہیں ملا۔");
  const [fund] = await db
    .select()
    .from(funds)
    .where(and(eq(funds.id, input.fundId), eq(funds.branchId, user.branchId)))
    .limit(1);
  if (!fund) throw new FundRuleError("فنڈ نہیں ملا۔");
  const [row] = await db
    .insert(donorPledges)
    .values({
      branchId: user.branchId,
      donorId: input.donorId,
      fundId: input.fundId,
      amountPaisa: input.amountPaisa,
      frequency: input.frequency ?? "monthly",
      dueDay: input.dueDay ?? null,
    })
    .returning();
  return row;
}

export async function listPledges(
  db: DbTx,
  branchId: number,
  donorId?: number,
): Promise<(DonorPledgeRow & { donorName: string })[]> {
  const conditions = [eq(donorPledges.branchId, branchId)];
  if (donorId) conditions.push(eq(donorPledges.donorId, donorId));
  const [pledgeRows, fundRows, donorRows] = await Promise.all([
    db.select().from(donorPledges).where(and(...conditions)).orderBy(desc(donorPledges.createdAt)),
    db.select().from(funds).where(eq(funds.branchId, branchId)),
    db.select().from(donors).where(eq(donors.branchId, branchId)),
  ]);
  const fundMap = new Map(fundRows.map((f) => [f.id, f]));
  const donorMap = new Map(donorRows.map((d) => [d.id, d]));
  return pledgeRows.map((p) => ({
    id: p.id,
    fundId: p.fundId,
    fundNameUr: fundMap.get(p.fundId)?.nameUr ?? "—",
    amountPaisa: p.amountPaisa,
    frequency: p.frequency,
    dueDay: p.dueDay,
    status: p.status,
    createdAt: p.createdAt,
    donorName: donorMap.get(p.donorId)?.name ?? "—",
  }));
}

/** Set a pledge's status — active / fulfilled / cancelled. */
export async function setPledgeStatus(
  db: Db = getDb(),
  user: CurrentUser,
  pledgeId: number,
  status: "active" | "fulfilled" | "cancelled",
): Promise<typeof donorPledges.$inferSelect> {
  const [row] = await db
    .update(donorPledges)
    .set({ status })
    .where(and(eq(donorPledges.id, pledgeId), eq(donorPledges.branchId, user.branchId)))
    .returning();
  if (!row) throw new FundRuleError("وعدہ نہیں ملا۔");
  return row;
}

export interface MonthlyStatement {
  donorId: number;
  donorName: string;
  donorPhone: string | null;
  madrasaName: string;
  year: number;
  month: number;
  receipts: DonorReceiptRow[];
  perFund: { fundCode: FundCode; fundNameUr: string; totalPaisa: number; count: number }[];
  totalPaisa: number;
  count: number;
}

/** Monthly statement for one donor — receipts in one Gregorian month. */
export async function getDonorMonthlyStatement(
  db: DbTx,
  branchId: number,
  donorId: number,
  year: number,
  month: number,
): Promise<MonthlyStatement | null> {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new FundRuleError("مہینہ یا سال درست نہیں ہے۔");
  }
  const [donor] = await db
    .select()
    .from(donors)
    .where(and(eq(donors.id, donorId), eq(donors.branchId, branchId)))
    .limit(1);
  if (!donor) return null;
  const from = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
  const to = new Date(Date.UTC(year, month, 1, 0, 0, 0));
  const [receiptRows, fundRows, settingsRows] = await Promise.all([
    db
      .select()
      .from(receipts)
      .where(
        and(
          eq(receipts.donorId, donorId),
          eq(receipts.branchId, branchId),
          gte(receipts.receivedDate, from),
          lt(receipts.receivedDate, to),
        ),
      )
      .orderBy(asc(receipts.receivedDate), asc(receipts.id)),
    db.select().from(funds).where(eq(funds.branchId, branchId)),
    db.select().from(settings).where(eq(settings.branchId, branchId)).limit(1),
  ]);
  const fundMap = new Map(fundRows.map((f) => [f.id, f]));
  const perFundMap = new Map<string, { fundCode: FundCode; fundNameUr: string; totalPaisa: number; count: number }>();
  for (const r of receiptRows) {
    const fund = fundMap.get(r.fundId);
    const key = fund?.code ?? "umoomi";
    const entry = perFundMap.get(key) ?? {
      fundCode: key as FundCode,
      fundNameUr: fund?.nameUr ?? "—",
      totalPaisa: 0,
      count: 0,
    };
    entry.totalPaisa += r.amountPaisa;
    entry.count += 1;
    perFundMap.set(key, entry);
  }
  return {
    donorId: donor.id,
    donorName: donor.name,
    donorPhone: donor.phone,
    madrasaName: settingsRows[0]?.madrasaName ?? "مدرسہ",
    year,
    month,
    receipts: receiptRows.map((r) => ({
      id: r.id,
      serial: r.serial,
      fundNameUr: fundMap.get(r.fundId)?.nameUr ?? "—",
      amountPaisa: r.amountPaisa,
      receivedDate: r.receivedDate,
      hijriDate: r.hijriDate,
    })),
    perFund: [...perFundMap.values()],
    totalPaisa: receiptRows.reduce((s, r) => s + r.amountPaisa, 0),
    count: receiptRows.length,
  };
}

/** Monthly statement text (Urdu) for wa.me share / print. */
export function buildStatementText(statement: MonthlyStatement): string {
  const lines = [
    `مدرسہ: ${statement.madrasaName}`,
    `ماہانہ بیان — ${monthNameUr(statement.month)} ${statement.year}`,
    `عطیہ دہندہ: ${statement.donorName}`,
    "",
  ];
  if (statement.count === 0) {
    lines.push("اس مہینے کوئی عطیہ درج نہیں ہوا۔");
  } else {
    for (const r of statement.receipts) {
      const date =
        r.receivedDate instanceof Date
          ? r.receivedDate.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
          : String(r.receivedDate);
      lines.push(`${date} — ${r.serial} — ${r.fundNameUr} — ${formatRs(r.amountPaisa)}`);
    }
    lines.push("");
    for (const f of statement.perFund) {
      lines.push(`${f.fundNameUr}: ${formatRs(f.totalPaisa)} (${f.count} رسید)`);
    }
  }
  lines.push(`کل: ${formatRs(statement.totalPaisa)}`);
  lines.push("جزاک اللہ خیراً۔");
  return lines.join("\n");
}

/** One-tap wa.me link for a donor's monthly statement, or null with no phone. */
export function donorStatementWhatsAppLink(statement: MonthlyStatement): string | null {
  return whatsAppLink(statement.donorPhone, buildStatementText(statement));
}
