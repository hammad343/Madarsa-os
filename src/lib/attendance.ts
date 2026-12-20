/**
 * attendance.ts — module C: Student attendance (daily register + monthly report).
 *
 * Spec §2.8 / §3.10 / §6.2. Statuses: present / absent / leave / half_day.
 * - Leave is EXCLUDED from the % (see calculations.attendancePercentage).
 * - Half-day counts as 0.5 attended out of 0.5+0.5... precisely: 0.5
 *   attended, 1.0 in the denominator (see calculations.ts).
 * - Exactly 75% is NOT flagged; only below 75% is flagged.
 * - "Sab hazir" marks the whole class present in one tap.
 * - Absent → one-tap parent WhatsApp via a wa.me link (NO auto-send, spec §8).
 * - Ustad marks only assigned students; bogus/foreign tokens are rejected
 *   server-side by requireUser() — every API route calls it first, and
 *   every student/class here is re-checked against the user's branch.
 */
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { attendance, classes, students } from "@/db/schema";
import { ServiceError } from "./madrasa-helpers";
import type { CurrentUser } from "./auth";
import { attendancePercentage, isAttendanceBelowThreshold, type AttendanceCounts } from "./calculations";
import { getAssignedClassIds } from "./students";
import {
  absenceMessageUr,
  isValidIsoDate,
  monthRange,
  normalizePkPhone,
  todayIsoDate,
  toHijriString,
  waMeLink,
} from "./madrasa-helpers";

export const ATTENDANCE_STATUSES = ["present", "absent", "leave", "half_day"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

const markSchema = z.object({
  studentId: z.number().int().positive(),
  status: z.enum(ATTENDANCE_STATUSES),
  note: z.string().trim().max(200).nullable().optional(),
});

export const markRegisterSchema = z.object({
  classId: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ درست نہیں۔"),
  marks: z.array(markSchema).min(1, "کم از کم ایک طالب علم کی حاضری لگائیں۔"),
});

export interface RegisterRow {
  studentId: number;
  studentName: string;
  fatherName: string | null;
  guardianPhone: string | null;
  status: AttendanceStatus | null;
  note: string | null;
  /** One-tap parent WhatsApp link when the student is absent (null otherwise / no phone). */
  absentWhatsAppLink: string | null;
}

export interface MonthlyStudentReport {
  studentId: number;
  studentName: string;
  present: number;
  absent: number;
  leave: number;
  halfDay: number;
  percentage: number | null;
  flagged: boolean;
}

/** Pure summary over raw attendance rows (DB-free, unit-tested). */
export function summarizeMonthlyAttendance(
  rows: { studentId: number; studentName: string; status: AttendanceStatus }[],
): MonthlyStudentReport[] {
  const byStudent = new Map<number, MonthlyStudentReport>();
  for (const r of rows) {
    let s = byStudent.get(r.studentId);
    if (!s) {
      s = { studentId: r.studentId, studentName: r.studentName, present: 0, absent: 0, leave: 0, halfDay: 0, percentage: null, flagged: false };
      byStudent.set(r.studentId, s);
    }
    if (r.status === "present") s.present += 1;
    else if (r.status === "absent") s.absent += 1;
    else if (r.status === "leave") s.leave += 1;
    else s.halfDay += 1;
  }
  const counts = (s: MonthlyStudentReport): AttendanceCounts => ({
    present: s.present,
    absent: s.absent,
    leave: s.leave,
    halfDay: s.halfDay,
  });
  for (const s of byStudent.values()) {
    s.percentage = attendancePercentage(counts(s));
    s.flagged = isAttendanceBelowThreshold(s.percentage, 75);
  }
  return [...byStudent.values()].sort((a, b) => a.studentName.localeCompare(b.studentName, "ur"));
}

/** Load a class in-branch; Ustad: only their assigned classes. Throws otherwise. */
async function assertClassAccess(db: Db, user: CurrentUser, classId: number): Promise<void> {
  const [row] = await db
    .select({ id: classes.id, ustadId: classes.ustadId })
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.branchId, user.branchId)))
    .limit(1);
  if (!row) throw new ServiceError("درجہ اس برانچ میں موجود نہیں۔");
  if (user.role === "ustad" && row.ustadId !== user.id) {
    throw new ServiceError("یہ درجہ آپ کو تفویض نہیں ہوا۔");
  }
}

/** Active students of a class (branch-scoped). */
async function classStudents(db: Db, user: CurrentUser, classId: number) {
  return db
    .select({
      id: students.id,
      name: students.name,
      fatherName: students.fatherName,
      guardianPhone: students.guardianPhone,
    })
    .from(students)
    .where(
      and(eq(students.branchId, user.branchId), eq(students.classId, classId), eq(students.status, "active")),
    )
    .orderBy(asc(students.name));
}

function absentLink(row: { studentName: string; guardianPhone: string | null }, dateIso: string): string | null {
  if (!normalizePkPhone(row.guardianPhone)) return null;
  return waMeLink(row.guardianPhone, absenceMessageUr(row.studentName, dateIso));
}

/** Daily register for a class + date: every active student with their mark (null = not marked yet). */
export async function getRegister(
  user: CurrentUser,
  classId: number,
  dateIso: string,
  db: Db = getDb(),
): Promise<{ date: string; hijriDate: string; rows: RegisterRow[] }> {
  if (!isValidIsoDate(dateIso)) throw new ServiceError("تاریخ درست نہیں۔");
  await assertClassAccess(db, user, classId);
  const kids = await classStudents(db, user, classId);
  const marks = await db
    .select({ studentId: attendance.studentId, status: attendance.status, note: attendance.note })
    .from(attendance)
    .where(
      and(
        eq(attendance.branchId, user.branchId),
        eq(attendance.classId, classId),
        eq(attendance.date, dateIso),
      ),
    );
  const byStudent = new Map(marks.map((m) => [m.studentId, m]));
  return {
    date: dateIso,
    hijriDate: toHijriString(dateIso),
    rows: kids.map((k) => {
      const m = byStudent.get(k.id);
      const status = (m?.status ?? null) as AttendanceStatus | null;
      return {
        studentId: k.id,
        studentName: k.name,
        fatherName: k.fatherName,
        guardianPhone: k.guardianPhone,
        status,
        note: m?.note ?? null,
        absentWhatsAppLink: status === "absent" ? absentLink({ studentName: k.name, guardianPhone: k.guardianPhone }, dateIso) : null,
      };
    }),
  };
}

/** Mark (or re-mark) attendance for a class on a date. Ustad: assigned classes only. */
export async function markRegister(
  user: CurrentUser,
  raw: unknown,
  db: Db = getDb(),
): Promise<{ marked: number; date: string }> {
  const parsed = markRegisterSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "حاضری کا ڈیٹا درست نہیں۔");
  }
  const { classId, date, marks } = parsed.data;
  if (!isValidIsoDate(date)) throw new ServiceError("تاریخ درست نہیں۔");
  if (user.role === "accountant") throw new ServiceError("اکاؤنٹنٹ حاضری نہیں لگا سکتا۔");
  await assertClassAccess(db, user, classId);
  const kids = await classStudents(db, user, classId);
  const kidIds = new Set(kids.map((k) => k.id));
  for (const m of marks) {
    if (!kidIds.has(m.studentId)) {
      throw new ServiceError("حاضری میں ایسا طالب علم ہے جو اس درجے میں نہیں۔");
    }
  }
  const hijri = toHijriString(date);
  for (const m of marks) {
    const [existing] = await db
      .select({ id: attendance.id })
      .from(attendance)
      .where(
        and(
          eq(attendance.branchId, user.branchId),
          eq(attendance.classId, classId),
          eq(attendance.studentId, m.studentId),
          eq(attendance.date, date),
        ),
      )
      .limit(1);
    if (existing) {
      await db
        .update(attendance)
        .set({ status: m.status, note: m.note ?? null, markedById: user.id, updatedAt: new Date() })
        .where(eq(attendance.id, existing.id));
    } else {
      await db.insert(attendance).values({
        branchId: user.branchId,
        classId,
        studentId: m.studentId,
        date,
        hijriDate: hijri,
        status: m.status,
        note: m.note ?? null,
        markedById: user.id,
      });
    }
  }
  return { marked: marks.length, date };
}

/** One-tap "Sab hazir" — the whole active class present for the date. */
export async function markAllPresent(
  user: CurrentUser,
  classId: number,
  dateIso: string,
  db: Db = getDb(),
): Promise<{ marked: number; date: string }> {
  if (!isValidIsoDate(dateIso)) throw new ServiceError("تاریخ درست نہیں۔");
  if (user.role === "accountant") throw new ServiceError("اکاؤنٹنٹ حاضری نہیں لگا سکتا۔");
  await assertClassAccess(db, user, classId);
  const kids = await classStudents(db, user, classId);
  return markRegister(
    user,
    { classId, date: dateIso, marks: kids.map((k) => ({ studentId: k.id, status: "present" as const })) },
    db,
  );
}

/** Monthly report for a class: per-student counts, %, and the <75% flag. */
export async function getMonthlyReport(
  user: CurrentUser,
  classId: number,
  year: number,
  month: number,
  db: Db = getDb(),
): Promise<{ classId: number; year: number; month: number; students: MonthlyStudentReport[] }> {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new ServiceError("مہینہ درست نہیں۔");
  }
  await assertClassAccess(db, user, classId);
  const { start, end } = monthRange(year, month);
  const kids = await classStudents(db, user, classId);
  const kidById = new Map(kids.map((k) => [k.id, k.name]));
  const rows = await db
    .select({ studentId: attendance.studentId, status: attendance.status })
    .from(attendance)
    .where(
      and(
        eq(attendance.branchId, user.branchId),
        eq(attendance.classId, classId),
        gte(attendance.date, start),
        lte(attendance.date, end),
      ),
    );
  const summarized = summarizeMonthlyAttendance(
    rows
      .filter((r) => kidById.has(r.studentId))
      .map((r) => ({ studentId: r.studentId, studentName: kidById.get(r.studentId) ?? "", status: r.status })),
  );
  // Students with no rows at all still appear (percentage null, not flagged).
  const seen = new Set(summarized.map((s) => s.studentId));
  for (const k of kids) {
    if (!seen.has(k.id)) {
      summarized.push({ studentId: k.id, studentName: k.name, present: 0, absent: 0, leave: 0, halfDay: 0, percentage: null, flagged: false });
    }
  }
  summarized.sort((a, b) => a.studentName.localeCompare(b.studentName, "ur"));
  return { classId, year, month, students: summarized };
}

/** Today's date helper for the register page default. */
export function todayForRegister(): string {
  return todayIsoDate();
}

/** Re-exported for callers that need the assigned-class list (attendance page filter). */
export { getAssignedClassIds };
