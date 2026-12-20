/**
 * branches.ts — Multi-branch support + settings (module E).
 *
 * One madrasa, many branches. Every query filters branch_id; only the
 * consolidated committee report looks across branches — and it keeps each
 * branch's madrasa and masjid sections separate.
 *
 * GAP DECISIONS (spec §2.18 / §3.1 / §3.22 — sources are silent):
 * - Only the Muhtamim creates a new branch. A new branch gets its own
 *   settings row and the same 8 default funds as first-run setup.
 * - Branch switching: Muhtamim / Nazim / Accountant may switch branches
 *   (the switch is stored in a `madrasa_branch` cookie). Ustad stays on
 *   his own branch — he only ever sees his assigned students + timings.
 * - Branch 1's name ("Jamia Qasim-ul-Uloom, Multan") is the seeded
 *   DEFAULT in first-run setup; the app itself starts empty and no branch
 *   name is hardcoded as data anywhere in this module.
 * - Opening-balance edits are audited as a zero-amount ledger entry
 *   (referenceType "opening_adjustment") carrying old → new + the reason,
 *   so the audit trail lives in the ledger without moving any money.
 */

import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { funds, ledgerEntries, settings, users, branches } from "@/db/schema";
import { hashPin, isValidPin } from "./auth";
import { rsToPaisa } from "./format";
import { computeFundBalances, type FundBalance, type LedgerRow } from "./masjid";
import type { Role } from "./masjid";
import { FundRuleError } from "./fund-rules";

export const BRANCH_COOKIE = "madrasa_branch";

/** The 8 default funds every branch starts with — mirrors src/lib/setup.ts DEFAULT_FUNDS. */
export const BRANCH_DEFAULT_FUNDS = [
  { kind: "madrasa", code: "zakat", nameUr: "زکوٰۃ", nameEn: "Zakat", isZakat: true },
  { kind: "madrasa", code: "sadqa", nameUr: "صدقہ", nameEn: "Sadqa", isZakat: false },
  { kind: "madrasa", code: "fitrana", nameUr: "فطرانہ", nameEn: "Fitrana", isZakat: false },
  { kind: "madrasa", code: "tameerat", nameUr: "تعمیرات", nameEn: "Tameerat (Construction)", isZakat: false },
  { kind: "madrasa", code: "umoomi", nameUr: "عمومی", nameEn: "Umoomi (General)", isZakat: false },
  { kind: "masjid", code: "masjid_tameer", nameUr: "تعمیر مسجد", nameEn: "Masjid Tameer", isZakat: false },
  { kind: "masjid", code: "masjid_umoomi", nameUr: "مسجد عمومی", nameEn: "Masjid Umoomi", isZakat: false },
  { kind: "masjid", code: "masjid_sadqa", nameUr: "صدقہ مسجد", nameEn: "Masjid Sadqa", isZakat: false },
] as const;

export interface SessionUser {
  id: number;
  branchId: number;
  name: string;
  role: Role;
}

// ---------------------------------------------------------------------------
// Pure helpers (no DB) — tested in src/lib/__tests__/branches.test.ts
// ---------------------------------------------------------------------------

/**
 * Pick the active branch: the cookie branch wins when it exists and the
 * role may switch; otherwise the user's own branch. Ustad never switches.
 */
export function pickActiveBranch(input: {
  userBranchId: number;
  userRole: Role;
  cookieBranchId: number | null;
  knownBranchIds: number[];
}): number {
  if (
    input.userRole !== "ustad" &&
    input.cookieBranchId !== null &&
    input.knownBranchIds.includes(input.cookieBranchId)
  ) {
    return input.cookieBranchId;
  }
  return input.userBranchId;
}

export function parseBranchCookie(value: string | undefined | null): number | null {
  if (!value) return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function validateBranchInput(input: { name?: string; city?: string }): { ok: boolean; error: string } {
  if (!input.name?.trim()) return { ok: false, error: "شاخ کا نام درج کرنا ضروری ہے۔" };
  if (input.name.trim().length > 200) return { ok: false, error: "شاخ کا نام بہت لمبا ہے۔" };
  return { ok: true, error: "" };
}

export function validateOpeningBalanceChange(input: {
  newOpeningRs?: number;
  note?: string;
}): { ok: boolean; error: string } {
  if (!Number.isFinite(input.newOpeningRs) || (input.newOpeningRs as number) < 0) {
    return { ok: false, error: "ابتدائی بیلنس صفر یا اس سے زیادہ ہونا چاہیے۔" };
  }
  if (!input.note?.trim()) {
    return { ok: false, error: "تبدیلی کی وجہ (آڈٹ نوٹ) لکھنا ضروری ہے۔" };
  }
  return { ok: true, error: "" };
}

export function validateNewUser(input: { name?: string; role?: string; pin?: string }): { ok: boolean; error: string } {
  if (!input.name?.trim()) return { ok: false, error: "نام درج کرنا ضروری ہے۔" };
  if (!["muhtamim", "nazim", "ustad", "accountant"].includes(input.role ?? "")) {
    return { ok: false, error: "عہدہ درست چنیں۔" };
  }
  if (!input.pin || !isValidPin(input.pin)) {
    return { ok: false, error: "PIN چار سے چھ ہندسوں کا ہونا چاہیے۔" };
  }
  return { ok: true, error: "" };
}

/** Per-branch report aggregation (pure): per-fund opening/income/expense/closing + totals. */
export function aggregateBranchReport(
  branchId: number,
  fundRows: { id: number; code: string; kind: "madrasa" | "masjid"; openingBalancePaisa: number }[],
  entryRows: LedgerRow[],
): { branchId: number; madrasa: FundBalance[]; masjid: FundBalance[] } {
  const balances = computeFundBalances(fundRows, entryRows);
  return {
    branchId,
    madrasa: balances.filter((b) => b.kind === "madrasa"),
    masjid: balances.filter((b) => b.kind === "masjid"),
  };
}

// ---------------------------------------------------------------------------
// DB services
// ---------------------------------------------------------------------------

export async function listBranches(db: Db) {
  return db.select({ id: branches.id, name: branches.name, city: branches.city }).from(branches).orderBy(branches.id);
}

export interface CreateBranchInput {
  name: string;
  city?: string;
  address?: string;
  phone?: string;
}

/** Create a branch — Muhtamim only. Branch + settings + 8 funds, one transaction. */
export async function createBranch(db: Db, user: SessionUser, input: CreateBranchInput) {
  if (user.role !== "muhtamim") {
    throw new FundRuleError("نئی شاخ صرف مہتمم بنا سکتا ہے۔");
  }
  const check = validateBranchInput(input);
  if (!check.ok) throw new FundRuleError(check.error);

  const result = await db.transaction(async (tx) => {
    const [branch] = await tx
      .insert(branches)
      .values({
        name: input.name.trim(),
        city: input.city?.trim() || null,
        address: input.address?.trim() || null,
        phone: input.phone?.trim() || null,
      })
      .returning({ id: branches.id });

    await tx.insert(settings).values({
      branchId: branch.id,
      madrasaName: input.name.trim(),
      muhtamimName: user.name,
      isSetupComplete: true,
    });

    for (const fund of BRANCH_DEFAULT_FUNDS) {
      await tx.insert(funds).values({
        branchId: branch.id,
        kind: fund.kind as "madrasa" | "masjid",
        code: fund.code as
          | "zakat"
          | "sadqa"
          | "fitrana"
          | "tameerat"
          | "umoomi"
          | "masjid_tameer"
          | "masjid_umoomi"
          | "masjid_sadqa",
        nameUr: fund.nameUr,
        nameEn: fund.nameEn,
        isZakat: fund.isZakat,
      });
    }
    return { branchId: branch.id };
  });
  return result;
}

/** Resolve the active branch for a request (cookie value already parsed). */
export async function resolveActiveBranchId(
  db: Db,
  user: SessionUser,
  cookieBranchId: number | null,
): Promise<number> {
  const all = await listBranches(db);
  return pickActiveBranch({
    userBranchId: user.branchId,
    userRole: user.role,
    cookieBranchId,
    knownBranchIds: all.map((b) => b.id),
  });
}

export async function getBranchSettings(db: Db, branchId: number) {
  const rows = await db.select().from(settings).where(eq(settings.branchId, branchId)).limit(1);
  return rows[0] ?? null;
}

/** Rename the madrasa (settings) for a branch — Muhtamim only. */
export async function renameMadrasa(db: Db, user: SessionUser, branchId: number, madrasaName: string) {
  if (user.role !== "muhtamim") {
    throw new FundRuleError("مدرسہ کا نام صرف مہتمم بدل سکتا ہے۔");
  }
  if (!madrasaName.trim()) throw new FundRuleError("مدرسہ کا نام درج کرنا ضروری ہے۔");
  await db
    .update(settings)
    .set({ madrasaName: madrasaName.trim(), updatedAt: new Date() })
    .where(eq(settings.branchId, branchId));
  return { ok: true };
}

/** All funds of a branch (for the opening-balance editor in settings). */
export async function listBranchFunds(db: Db, branchId: number) {
  return db.select().from(funds).where(eq(funds.branchId, branchId)).orderBy(funds.id);
}

export interface OpeningBalanceInput {
  branchId: number;
  fundId: number;
  newOpeningRs: number;
  note: string;
}

/**
 * Edit a fund's opening balance — Muhtamim only. Writes the new opening
 * figure AND a zero-amount ledger entry carrying old → new + the audit
 * note, so the change is visible in the audit trail without moving money.
 */
export async function updateOpeningBalance(db: Db, user: SessionUser, input: OpeningBalanceInput) {
  if (user.role !== "muhtamim") {
    throw new FundRuleError("ابتدائی بیلنس صرف مہتمم بدل سکتا ہے۔");
  }
  const check = validateOpeningBalanceChange({ newOpeningRs: input.newOpeningRs, note: input.note });
  if (!check.ok) throw new FundRuleError(check.error);
  const [fund] = await db
    .select()
    .from(funds)
    .where(and(eq(funds.id, input.fundId), eq(funds.branchId, input.branchId)))
    .limit(1);
  if (!fund) throw new FundRuleError("فنڈ نہیں ملا۔");
  const newOpeningPaisa = rsToPaisa(input.newOpeningRs);
  await db.transaction(async (tx) => {
    await tx
      .update(funds)
      .set({ openingBalancePaisa: newOpeningPaisa, updatedAt: new Date() })
      .where(eq(funds.id, fund.id));
    await tx.insert(ledgerEntries).values({
      branchId: input.branchId,
      fundId: fund.id,
      type: "income",
      amountPaisa: 0,
      category: "opening-adjustment",
      description: `ابتدائی بیلنس تبدیل: ${fund.nameUr} — Rs ${(fund.openingBalancePaisa / 100).toLocaleString("en-US")} سے Rs ${input.newOpeningRs.toLocaleString("en-US")} — وجہ: ${input.note.trim()} — ${user.name}`,
      referenceType: "opening_adjustment",
      createdById: user.id,
    });
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Role / PIN management (settings) — Muhtamim / Nazim only
// ---------------------------------------------------------------------------

export async function listBranchUsers(db: Db, branchId: number) {
  return db
    .select({ id: users.id, name: users.name, role: users.role, phone: users.phone, isActive: users.isActive })
    .from(users)
    .where(eq(users.branchId, branchId))
    .orderBy(users.id);
}

export interface CreateUserInput {
  branchId: number;
  name: string;
  role: Role;
  pin: string;
  phone?: string;
}

export async function createBranchUser(db: Db, user: SessionUser, input: CreateUserInput) {
  if (user.role !== "muhtamim" && user.role !== "nazim") {
    throw new FundRuleError("نیا صارف صرف مہتمم یا ناظم بنا سکتا ہے۔");
  }
  const check = validateNewUser({ name: input.name, role: input.role, pin: input.pin });
  if (!check.ok) throw new FundRuleError(check.error);
  const pinHash = await hashPin(input.pin);
  const [row] = await db
    .insert(users)
    .values({
      branchId: input.branchId,
      name: input.name.trim(),
      role: input.role,
      pinHash,
      phone: input.phone?.trim() || null,
    })
    .returning({ id: users.id });
  return { userId: row.id };
}

export async function setBranchUserActive(db: Db, user: SessionUser, targetUserId: number, isActive: boolean) {
  if (user.role !== "muhtamim" && user.role !== "nazim") {
    throw new FundRuleError("صارف کی حیثیت صرف مہتمم یا ناظم بدل سکتا ہے۔");
  }
  if (targetUserId === user.id) {
    throw new FundRuleError("آپ اپنا اکاؤنٹ خود بند نہیں کر سکتے۔");
  }
  await db.update(users).set({ isActive }).where(eq(users.id, targetUserId));
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Consolidated committee report — ALL branches, madrasa + masjid per branch
// ---------------------------------------------------------------------------

export interface ConsolidatedReport {
  branches: {
    branchId: number;
    branchName: string;
    madrasa: FundBalance[];
    masjid: FundBalance[];
    madrasaClosingPaisa: number;
    masjidClosingPaisa: number;
  }[];
  totals: { madrasaClosingPaisa: number; masjidClosingPaisa: number };
}

/**
 * Consolidated committee report, built directly against the funds +
 * ledger tables (the reports module owns the report page; this query is
 * the shared shape — see integration note in the module-E report).
 * Madrasa and masjid totals stay separate in every branch and in the
 * grand total: masjid money is never folded into a madrasa total.
 */
export async function getConsolidatedCommitteeReport(db: Db): Promise<ConsolidatedReport> {
  const branchRows = await listBranches(db);
  const fundRows = await db.select().from(funds);
  const entryRows = await db
    .select({
      branchId: ledgerEntries.branchId,
      fundId: ledgerEntries.fundId,
      type: ledgerEntries.type,
      amountPaisa: ledgerEntries.amountPaisa,
      transferGroupId: ledgerEntries.transferGroupId,
    })
    .from(ledgerEntries)
    .orderBy(desc(ledgerEntries.createdAt));

  const out: ConsolidatedReport = { branches: [], totals: { madrasaClosingPaisa: 0, masjidClosingPaisa: 0 } };
  for (const b of branchRows) {
    const section = aggregateBranchReport(
      b.id,
      fundRows
        .filter((f) => f.branchId === b.id)
        .map((f) => ({ id: f.id, code: f.code, kind: f.kind, openingBalancePaisa: f.openingBalancePaisa })),
      entryRows.filter((e) => e.branchId === b.id),
    );
    const madrasaClosing = section.madrasa.reduce((s, r) => s + r.closingPaisa, 0);
    const masjidClosing = section.masjid.reduce((s, r) => s + r.closingPaisa, 0);
    out.branches.push({
      branchId: b.id,
      branchName: b.name,
      madrasa: section.madrasa,
      masjid: section.masjid,
      madrasaClosingPaisa: madrasaClosing,
      masjidClosingPaisa: masjidClosing,
    });
    out.totals.madrasaClosingPaisa += madrasaClosing;
    out.totals.masjidClosingPaisa += masjidClosing;
  }
  return out;
}
