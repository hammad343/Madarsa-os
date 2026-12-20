/**
 * reports.ts — Committee reports + PEIRA export.
 *
 * Monthly fund-balance report per fund (opening / income / expense /
 * closing, audit-ready), monthly attendance summary (per-student %,
 * <75% flags — exactly 75% is NOT flagged), consolidated multi-branch
 * report, and the PEIRA export (profile + funds summary + student list
 * as downloadable text and CSV — export-only, no import).
 *
 * Masjid money is NEVER mixed into madrasa totals (spec §4.4): the
 * report keeps a separate masjid section, and the verified example
 * balance Rs 18,968 stays in the masjid section only.
 */
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { attendance, branches, classes, funds, ledgerEntries, settings, students } from "@/db/schema";
import { attendancePercentage, isAttendanceBelowThreshold } from "./calculations";
import type { FundCode } from "./fund-rules";
import { daysInMonth } from "./payroll";

export interface FundReportEntry {
  fundId: number;
  type: "income" | "expense" | "transfer";
  amountPaisa: number;
  date: Date;
  /**
   * Transfer group id, when this row is a transfer leg. Legs whose group
   * starts with "pending:" are awaiting Nazim approval and move NO money
   * yet — excluded from opening, income, expense and closing alike (same
   * rule as ledger.ts, so the committee report agrees with the funds page
   * while a transfer is pending).
   */
  transferGroupId?: string | null;
}

export interface FundInfo {
  id: number;
  code: FundCode;
  nameUr: string;
  kind: "madrasa" | "masjid";
  openingBalancePaisa: number;
}

export interface FundMonthlyReport {
  fundId: number;
  fundCode: FundCode;
  fundNameUr: string;
  kind: "madrasa" | "masjid";
  openingPaisa: number;
  incomePaisa: number;
  expensePaisa: number;
  closingPaisa: number;
}

/**
 * One fund's monthly report (pure over ledger rows).
 * Opening = register opening + all income/expense BEFORE this month.
 * Closing = opening + this month's income − this month's expense.
 * Transfers are stored as two rows (expense out / income in) so they fold in.
 */
export function computeFundMonthlyReport(
  fund: FundInfo,
  entries: FundReportEntry[],
  month: number,
  year: number,
): FundMonthlyReport {
  let opening = fund.openingBalancePaisa;
  let income = 0;
  let expense = 0;
  for (const e of entries) {
    if (e.fundId !== fund.id) continue;
    // Pending transfers (awaiting Nazim approval) move NO money yet.
    if (e.transferGroupId?.startsWith("pending:")) continue;
    const d = new Date(e.date);
    const inMonth = d.getFullYear() === year && d.getMonth() + 1 === month;
    const beforeMonth = d.getFullYear() < year || (d.getFullYear() === year && d.getMonth() + 1 < month);
    if (inMonth) {
      if (e.type === "income") income += e.amountPaisa;
      else expense += e.amountPaisa;
    } else if (beforeMonth) {
      if (e.type === "income") opening += e.amountPaisa;
      else opening -= e.amountPaisa;
    }
  }
  return {
    fundId: fund.id,
    fundCode: fund.code,
    fundNameUr: fund.nameUr,
    kind: fund.kind,
    openingPaisa: opening,
    incomePaisa: income,
    expensePaisa: expense,
    closingPaisa: opening + income - expense,
  };
}

/** Reconciliation check: opening + income − expense must equal closing. */
export function reportReconciles(report: FundMonthlyReport): boolean {
  return report.openingPaisa + report.incomePaisa - report.expensePaisa === report.closingPaisa;
}

/** Sum a set of fund reports into one totals row (same-kind funds only). */
export function sumFundReports(reports: FundMonthlyReport[]): {
  openingPaisa: number;
  incomePaisa: number;
  expensePaisa: number;
  closingPaisa: number;
} {
  return reports.reduce(
    (acc, r) => ({
      openingPaisa: acc.openingPaisa + r.openingPaisa,
      incomePaisa: acc.incomePaisa + r.incomePaisa,
      expensePaisa: acc.expensePaisa + r.expensePaisa,
      closingPaisa: acc.closingPaisa + r.closingPaisa,
    }),
    { openingPaisa: 0, incomePaisa: 0, expensePaisa: 0, closingPaisa: 0 },
  );
}

// ---------------------------------------------------------------------------
// Attendance summary (pure over attendance rows)
// ---------------------------------------------------------------------------

export interface AttendanceSummaryRow {
  studentId: number;
  studentName: string;
  className: string | null;
  present: number;
  absent: number;
  leave: number;
  halfDay: number;
  percentage: number | null;
  flagged: boolean;
}

/** Per-student monthly attendance summary (pure). Leave excluded from %; <75% flagged. */
export function buildAttendanceSummary(
  rows: { studentId: number; studentName: string; className: string | null; status: string }[],
): AttendanceSummaryRow[] {
  const byStudent = new Map<
    number,
    { studentName: string; className: string | null; present: number; absent: number; leave: number; halfDay: number }
  >();
  for (const r of rows) {
    const cur = byStudent.get(r.studentId) ?? {
      studentName: r.studentName,
      className: r.className,
      present: 0,
      absent: 0,
      leave: 0,
      halfDay: 0,
    };
    if (r.status === "present") cur.present++;
    else if (r.status === "absent") cur.absent++;
    else if (r.status === "leave") cur.leave++;
    else if (r.status === "half_day") cur.halfDay++;
    byStudent.set(r.studentId, cur);
  }
  const out: AttendanceSummaryRow[] = [];
  for (const [studentId, c] of byStudent) {
    const percentage = attendancePercentage({
      present: c.present,
      absent: c.absent,
      leave: c.leave,
      halfDay: c.halfDay,
    });
    out.push({ studentId, ...c, percentage, flagged: isAttendanceBelowThreshold(percentage, 75) });
  }
  out.sort((a, b) => a.studentName.localeCompare(b.studentName, "ur"));
  return out;
}

// ---------------------------------------------------------------------------
// Consolidated multi-branch report (pure aggregation)
// ---------------------------------------------------------------------------

export interface BranchFundReport {
  branchId: number;
  branchName: string;
  funds: FundMonthlyReport[];
}

export interface ConsolidatedReport {
  branches: BranchFundReport[];
  /** Totals per fund code across branches (madrasa and masjid kept apart by code). */
  totalsByFund: Record<string, { openingPaisa: number; incomePaisa: number; expensePaisa: number; closingPaisa: number }>;
  madrasaTotals: { openingPaisa: number; incomePaisa: number; expensePaisa: number; closingPaisa: number };
  masjidTotals: { openingPaisa: number; incomePaisa: number; expensePaisa: number; closingPaisa: number };
}

/** Aggregate per-branch fund reports into one consolidated view. */
export function consolidateReports(branches: BranchFundReport[]): ConsolidatedReport {
  const totalsByFund: ConsolidatedReport["totalsByFund"] = {};
  const madrasaReports: FundMonthlyReport[] = [];
  const masjidReports: FundMonthlyReport[] = [];
  for (const b of branches) {
    for (const f of b.funds) {
      const t = totalsByFund[f.fundCode] ?? { openingPaisa: 0, incomePaisa: 0, expensePaisa: 0, closingPaisa: 0 };
      t.openingPaisa += f.openingPaisa;
      t.incomePaisa += f.incomePaisa;
      t.expensePaisa += f.expensePaisa;
      t.closingPaisa += f.closingPaisa;
      totalsByFund[f.fundCode] = t;
      if (f.kind === "madrasa") madrasaReports.push(f);
      else masjidReports.push(f);
    }
  }
  return {
    branches,
    totalsByFund,
    madrasaTotals: sumFundReports(madrasaReports),
    masjidTotals: sumFundReports(masjidReports),
  };
}

// ---------------------------------------------------------------------------
// PEIRA export (pure builders — text + CSV, export-only)
// ---------------------------------------------------------------------------

export interface PeiraStudent {
  name: string;
  className: string | null;
  fatherName: string | null;
  guardianPhone: string | null;
  isMustahiq: boolean;
  admissionDate: string | null;
  status: string;
}

export interface PeiraData {
  madrasaName: string;
  branchName: string;
  city: string | null;
  reportDate: string;
  funds: FundMonthlyReport[];
  students: PeiraStudent[];
}

export const PEIRA_CSV_STUDENT_COLUMNS = [
  "نام",
  "درجہ",
  "والد کا نام",
  "سرپرست فون",
  "مستحق",
  "داخلہ تاریخ",
  "حیثیت",
] as const;

function csvCell(value: string | number | null): string {
  const s = value === null || value === undefined ? "" : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

/** PEIRA export as plain text (profile + funds summary + student list). */
export function buildPeiraText(data: PeiraData): string {
  const lines: string[] = [
    `مدرسہ: ${data.madrasaName}`,
    `شاخ: ${data.branchName}${data.city ? `، ${data.city}` : ""}`,
    `تاریخ: ${data.reportDate}`,
    "",
    "--- فنڈز کا خلاصہ ---",
  ];
  for (const f of data.funds) {
    lines.push(
      `${f.fundNameUr}: ابتدائی ${Math.floor(f.openingPaisa / 100)} | آمدنی ${Math.floor(f.incomePaisa / 100)} | خرچ ${Math.floor(f.expensePaisa / 100)} | اختتامی ${Math.floor(f.closingPaisa / 100)}`,
    );
  }
  lines.push("", "--- طلبہ کی فہرست ---");
  for (const s of data.students) {
    lines.push(
      `${s.name} | ${s.className ?? "—"} | والد: ${s.fatherName ?? "—"} | فون: ${s.guardianPhone ?? "—"} | مستحق: ${s.isMustahiq ? "جی ہاں" : "نہیں"} | داخلہ: ${s.admissionDate ?? "—"}`,
    );
  }
  return lines.join("\n");
}

/** PEIRA export as CSV (profile + funds summary + student list sections). */
export function buildPeiraCsv(data: PeiraData): string {
  const lines: string[] = [
    csvCell("مدرسہ") + "," + csvCell(data.madrasaName),
    csvCell("شاخ") + "," + csvCell(data.branchName),
    csvCell("شہر") + "," + csvCell(data.city ?? ""),
    csvCell("تاریخ") + "," + csvCell(data.reportDate),
    "",
    csvCell("فنڈ") + "," + csvCell("ابتدائی") + "," + csvCell("آمدنی") + "," + csvCell("خرچ") + "," + csvCell("اختتامی"),
  ];
  for (const f of data.funds) {
    lines.push(
      [
        csvCell(f.fundNameUr),
        csvCell(Math.floor(f.openingPaisa / 100)),
        csvCell(Math.floor(f.incomePaisa / 100)),
        csvCell(Math.floor(f.expensePaisa / 100)),
        csvCell(Math.floor(f.closingPaisa / 100)),
      ].join(","),
    );
  }
  lines.push("");
  lines.push(PEIRA_CSV_STUDENT_COLUMNS.map((c) => csvCell(c)).join(","));
  for (const s of data.students) {
    lines.push(
      [
        csvCell(s.name),
        csvCell(s.className ?? ""),
        csvCell(s.fatherName ?? ""),
        csvCell(s.guardianPhone ?? ""),
        csvCell(s.isMustahiq ? "جی ہاں" : "نہیں"),
        csvCell(s.admissionDate ?? ""),
        csvCell(s.status),
      ].join(","),
    );
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Database service (branch-scoped reads).
// ---------------------------------------------------------------------------

export async function getMonthlyFundReport(
  db: Db,
  branchId: number,
  month: number,
  year: number,
): Promise<FundMonthlyReport[]> {
  const fundRows = await db
    .select({
      id: funds.id,
      code: funds.code,
      nameUr: funds.nameUr,
      kind: funds.kind,
      openingBalancePaisa: funds.openingBalancePaisa,
    })
    .from(funds)
    .where(eq(funds.branchId, branchId))
    .orderBy(asc(funds.id));
  const entries = await db
    .select({
      fundId: ledgerEntries.fundId,
      type: ledgerEntries.type,
      amountPaisa: ledgerEntries.amountPaisa,
      date: ledgerEntries.date,
      transferGroupId: ledgerEntries.transferGroupId,
    })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.branchId, branchId));
  return fundRows.map((f) =>
    computeFundMonthlyReport(
      {
        id: f.id,
        code: f.code as FundCode,
        nameUr: f.nameUr,
        kind: f.kind as "madrasa" | "masjid",
        openingBalancePaisa: f.openingBalancePaisa,
      },
      entries.map((e) => ({ ...e, type: e.type as "income" | "expense" | "transfer" })),
      month,
      year,
    ),
  );
}

export async function getAttendanceSummary(
  db: Db,
  branchId: number,
  month: number,
  year: number,
): Promise<AttendanceSummaryRow[]> {
  const dim = daysInMonth(year, month);
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const to = `${year}-${String(month).padStart(2, "0")}-${String(dim).padStart(2, "0")}`;
  const rows = await db
    .select({
      studentId: attendance.studentId,
      studentName: students.name,
      className: classes.name,
      status: attendance.status,
      date: attendance.date,
    })
    .from(attendance)
    .innerJoin(students, eq(attendance.studentId, students.id))
    .leftJoin(classes, eq(attendance.classId, classes.id))
    .where(eq(attendance.branchId, branchId));
  const inMonth = rows.filter((r) => r.date >= from && r.date <= to);
  return buildAttendanceSummary(inMonth);
}

export async function getConsolidatedReport(
  db: Db,
  branchIds: number[],
  month: number,
  year: number,
): Promise<ConsolidatedReport> {
  const perBranch: BranchFundReport[] = [];
  for (const branchId of branchIds) {
    const [branch] = await db
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .where(eq(branches.id, branchId))
      .limit(1);
    if (!branch) continue;
    const fundReports = await getMonthlyFundReport(db, branchId, month, year);
    perBranch.push({ branchId, branchName: branch.name, funds: fundReports });
  }
  return consolidateReports(perBranch);
}

export async function listAllBranches(db: Db): Promise<{ id: number; name: string }[]> {
  const rows = await db.select({ id: branches.id, name: branches.name }).from(branches).orderBy(asc(branches.id));
  return rows;
}

/** PEIRA data for one branch (current-month fund figures + active students). */
export async function getPeiraData(db: Db, branchId: number): Promise<PeiraData> {
  const now = new Date();
  const [setting] = await db
    .select({ madrasaName: settings.madrasaName })
    .from(settings)
    .where(eq(settings.branchId, branchId))
    .limit(1);
  const [branch] = await db
    .select({ name: branches.name, city: branches.city })
    .from(branches)
    .where(eq(branches.id, branchId))
    .limit(1);
  const fundReports = await getMonthlyFundReport(db, branchId, now.getMonth() + 1, now.getFullYear());
  const studentRows = await db
    .select({
      name: students.name,
      className: classes.name,
      fatherName: students.fatherName,
      guardianPhone: students.guardianPhone,
      isMustahiq: students.isMustahiq,
      admissionDate: students.admissionDate,
      status: students.status,
    })
    .from(students)
    .leftJoin(classes, eq(students.classId, classes.id))
    .where(and(eq(students.branchId, branchId), eq(students.status, "active")))
    .orderBy(asc(students.name));
  return {
    madrasaName: setting?.madrasaName ?? branch?.name ?? "مدرسہ",
    branchName: branch?.name ?? "—",
    city: branch?.city ?? null,
    reportDate: now.toISOString().slice(0, 10),
    funds: fundReports,
    students: studentRows,
  };
}
