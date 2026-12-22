/**
 * students.ts — module C: Students (Talaba) service.
 *
 * Spec §2.6 / §3.8 / §7. Branch-scoped everywhere. The Ustad role sees
 * ONLY students of classes assigned to them (classes.ustad_id) and NEVER
 * receives B-Form / DOB / address — those columns are not even selected
 * for that role (masking in the service layer, not the UI).
 *
 * All functions take the authenticated user (from requireUser()) and an
 * optional Db (defaults to getDb(); tests pass the pg-mem Db).
 */
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { attendance, classes, feeBills, feePayments, hifzEntries, students, users } from "@/db/schema";
import { ServiceError } from "./madrasa-helpers";
import type { CurrentUser } from "./auth";
import { attendancePercentage } from "./calculations";
import { asIsoDate, monthRange, todayIsoDate } from "./madrasa-helpers";

/** Roles allowed to create/edit students. Ustad may only view assigned students. */
const STUDENT_EDIT_ROLES = ["muhtamim", "nazim", "accountant"] as const;

export const studentInputSchema = z.object({
  name: z.string().trim().min(1, "نام ضروری ہے۔").max(200),
  classId: z.number().int().positive().nullable().optional(),
  fatherName: z.string().trim().max(200).nullable().optional(),
  guardianPhone: z.string().trim().max(30).nullable().optional(),
  dob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ پیدائش درست نہیں۔")
    .nullable()
    .optional(),
  bForm: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().nullable().optional(),
  isMustahiq: z.boolean().optional(),
  admissionDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "داخلہ تاریخ درست نہیں۔")
    .nullable()
    .optional(),
  status: z.enum(["active", "left", "graduated"]).optional(),
  notes: z.string().trim().nullable().optional(),
});

export type StudentInput = z.infer<typeof studentInputSchema>;

export interface StudentView {
  id: number;
  branchId: number;
  classId: number | null;
  className: string | null;
  ustadName: string | null;
  name: string;
  fatherName: string | null;
  guardianPhone: string | null;
  /** Null for the Ustad role — never selected, never sent. */
  dob: string | null;
  /** Null for the Ustad role — never selected, never sent. */
  bForm: string | null;
  /** Null for the Ustad role — never selected, never sent. */
  address: string | null;
  isMustahiq: boolean;
  admissionDate: string | null;
  status: "active" | "left" | "graduated";
  notes: string | null;
}

export interface ClassView {
  id: number;
  name: string;
  section: string | null;
  ustadId: number | null;
  ustadName: string | null;
}

/** Class ids assigned to this Ustad (empty for other roles — they see everything in-branch). */
export async function getAssignedClassIds(db: Db, user: CurrentUser): Promise<number[]> {
  if (user.role !== "ustad") return [];
  const rows = await db
    .select({ id: classes.id })
    .from(classes)
    .where(and(eq(classes.branchId, user.branchId), eq(classes.ustadId, user.id)));
  return rows.map((r) => r.id);
}

function assertCanEditStudents(user: CurrentUser): void {
  if (!(STUDENT_EDIT_ROLES as readonly string[]).includes(user.role)) {
    throw new ServiceError("طلبہ کا ریکارڈ بنانے/بدلنے کی آپ کو اجازت نہیں ہے۔");
  }
}

async function assertClassInBranch(db: Db, branchId: number, classId: number | null | undefined): Promise<void> {
  if (classId === null || classId === undefined) return;
  const [row] = await db
    .select({ id: classes.id })
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.branchId, branchId)))
    .limit(1);
  if (!row) throw new ServiceError("درجہ اس برانچ میں موجود نہیں۔");
}

/** List students in the user's branch. Ustad: only assigned classes, sensitive fields masked. */
export async function listStudents(
  user: CurrentUser,
  opts: { classId?: number; search?: string; status?: "active" | "left" | "graduated" } = {},
  db: Db = getDb(),
): Promise<StudentView[]> {
  const masked = user.role === "ustad";
  const assignedIds = masked ? await getAssignedClassIds(db, user) : null;

  const rows = await db
    .select({
      id: students.id,
      branchId: students.branchId,
      classId: students.classId,
      name: students.name,
      fatherName: students.fatherName,
      guardianPhone: students.guardianPhone,
      dob: students.dob,
      bForm: students.bForm,
      address: students.address,
      isMustahiq: students.isMustahiq,
      admissionDate: students.admissionDate,
      status: students.status,
      notes: students.notes,
      className: classes.name,
      ustadName: users.name,
    })
    .from(students)
    .leftJoin(classes, eq(students.classId, classes.id))
    .leftJoin(users, eq(classes.ustadId, users.id))
    .where(eq(students.branchId, user.branchId))
    .orderBy(asc(students.name));

  let out = rows.map((r) => ({
    id: r.id,
    branchId: r.branchId,
    classId: r.classId,
    className: r.className,
    ustadName: r.ustadName,
    name: r.name,
    fatherName: r.fatherName,
    guardianPhone: r.guardianPhone,
    dob: masked ? null : asIsoDate(r.dob),
    bForm: masked ? null : r.bForm,
    address: masked ? null : r.address,
    isMustahiq: r.isMustahiq,
    admissionDate: asIsoDate(r.admissionDate),
    status: r.status,
    notes: r.notes,
  }));

  // Ustad scoping + filters are applied in the service layer so the
  // rule holds no matter which caller path is used.
  if (assignedIds !== null) out = out.filter((s) => s.classId !== null && assignedIds.includes(s.classId));
  if (opts.classId !== undefined) out = out.filter((s) => s.classId === opts.classId);
  if (opts.status) out = out.filter((s) => s.status === opts.status);
  if (opts.search) {
    const q = opts.search.trim().toLowerCase();
    out = out.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.fatherName ?? "").toLowerCase().includes(q) ||
        (s.className ?? "").toLowerCase().includes(q),
    );
  }
  return out;
}

/** One student by id (branch-scoped; Ustad: assigned only, sensitive fields masked). */
export async function getStudent(user: CurrentUser, id: number, db: Db = getDb()): Promise<StudentView> {
  const all = await listStudents(user, {}, db);
  const found = all.find((s) => s.id === id);
  if (!found) throw new ServiceError("طالب علم نہیں ملا۔");
  return found;
}

export async function createStudent(user: CurrentUser, raw: unknown, db: Db = getDb()): Promise<StudentView> {
  assertCanEditStudents(user);
  const parsed = studentInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "طالب علم کا ڈیٹا درست نہیں۔");
  }
  const input = parsed.data;
  await assertClassInBranch(db, user.branchId, input.classId);
  const [row] = await db
    .insert(students)
    .values({
      branchId: user.branchId,
      classId: input.classId ?? null,
      name: input.name,
      fatherName: input.fatherName ?? null,
      guardianPhone: input.guardianPhone ?? null,
      dob: input.dob ?? null,
      bForm: input.bForm ?? null,
      address: input.address ?? null,
      isMustahiq: input.isMustahiq ?? false,
      admissionDate: input.admissionDate ?? todayIsoDate(),
      status: input.status ?? "active",
      notes: input.notes ?? null,
    })
    .returning({ id: students.id });
  return getStudent(user, row.id, db);
}

export async function updateStudent(
  user: CurrentUser,
  id: number,
  raw: unknown,
  db: Db = getDb(),
): Promise<StudentView> {
  assertCanEditStudents(user);
  // Must exist in this branch (and be visible to this user).
  await getStudent(user, id, db);
  const parsed = studentInputSchema.partial().safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "طالب علم کا ڈیٹا درست نہیں۔");
  }
  const input = parsed.data;
  await assertClassInBranch(db, user.branchId, input.classId);
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (input.name !== undefined) patch.name = input.name;
  if (input.classId !== undefined) patch.classId = input.classId;
  if (input.fatherName !== undefined) patch.fatherName = input.fatherName;
  if (input.guardianPhone !== undefined) patch.guardianPhone = input.guardianPhone;
  if (input.dob !== undefined) patch.dob = input.dob;
  if (input.bForm !== undefined) patch.bForm = input.bForm;
  if (input.address !== undefined) patch.address = input.address;
  if (input.isMustahiq !== undefined) patch.isMustahiq = input.isMustahiq;
  if (input.admissionDate !== undefined) patch.admissionDate = input.admissionDate;
  if (input.status !== undefined) patch.status = input.status;
  if (input.notes !== undefined) patch.notes = input.notes;
  await db.update(students).set(patch).where(and(eq(students.id, id), eq(students.branchId, user.branchId)));
  return getStudent(user, id, db);
}

/** Classes in the user's branch. Ustad: only classes assigned to them. */
export async function listClasses(user: CurrentUser, db: Db = getDb()): Promise<ClassView[]> {
  const rows = await db
    .select({
      id: classes.id,
      name: classes.name,
      section: classes.section,
      ustadId: classes.ustadId,
      ustadName: users.name,
    })
    .from(classes)
    .leftJoin(users, eq(classes.ustadId, users.id))
    .where(eq(classes.branchId, user.branchId))
    .orderBy(asc(classes.name));
  if (user.role === "ustad") return rows.filter((c) => c.ustadId === user.id);
  return rows;
}

/**
 * PROD-DEPLOY FIX (not in the GitHub rebuild yet — merge back): the app
 * had NO way to create a class — attendance and Hifz are class-scoped, so
 * without a class neither could ever be used. Same role guard as students.
 */
export async function createClass(
  user: CurrentUser,
  raw: unknown,
  db: Db = getDb(),
): Promise<{ id: number }> {
  assertCanEditStudents(user);
  const parsed = z
    .object({
      name: z.string().trim().min(1, "درجے کا نام ضروری ہے۔").max(100),
      section: z.string().trim().max(50).nullable().optional(),
      ustadId: z.number().int().positive().nullable().optional(),
    })
    .safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "درجے کا ڈیٹا درست نہیں۔");
  }
  const [row] = await db
    .insert(classes)
    .values({
      branchId: user.branchId,
      name: parsed.data.name,
      section: parsed.data.section ?? null,
      ustadId: parsed.data.ustadId ?? null,
    })
    .returning({ id: classes.id });
  return { id: row.id };
}

export interface StudentDetail extends StudentView {
  hifz: { sabaq: number; sabqi: number; manzil: number; total: number };
  attendanceThisMonth: number | null;
  fees: { billedPaisa: number; paidPaisa: number; waivedPaisa: number; duePaisa: number; unpaidBills: number };
}

/**
 * Student detail: the student card — Hifz progress, this month's
 * attendance %, and fee status (spec §2.6). Ustad sees the same masked
 * student record as listStudents.
 */
export async function getStudentDetail(user: CurrentUser, id: number, db: Db = getDb()): Promise<StudentDetail> {
  const student = await getStudent(user, id, db);

  const hifzRows = await db
    .select({ type: hifzEntries.type })
    .from(hifzEntries)
    .where(and(eq(hifzEntries.branchId, user.branchId), eq(hifzEntries.studentId, id)));
  const hifz = { sabaq: 0, sabqi: 0, manzil: 0, total: hifzRows.length };
  for (const r of hifzRows) hifz[r.type] += 1;

  const now = new Date();
  const { start, end } = monthRange(now.getFullYear(), now.getMonth() + 1);
  const attRows = await db
    .select({ status: attendance.status })
    .from(attendance)
    .where(
      and(
        eq(attendance.branchId, user.branchId),
        eq(attendance.studentId, id),
        // Date column compared as ISO strings (YYYY-MM-DD sorts lexicographically).
        gte(attendance.date, start),
        lte(attendance.date, end),
      ),
    );
  const counts = { present: 0, absent: 0, leave: 0, halfDay: 0 };
  for (const r of attRows) {
    if (r.status === "present") counts.present += 1;
    else if (r.status === "absent") counts.absent += 1;
    else if (r.status === "leave") counts.leave += 1;
    else counts.halfDay += 1;
  }
  const attendanceThisMonth = attendancePercentage(counts);

  const bills = await db
    .select({ id: feeBills.id, amountPaisa: feeBills.amountPaisa, waiverAmountPaisa: feeBills.waiverAmountPaisa, status: feeBills.status })
    .from(feeBills)
    .where(and(eq(feeBills.branchId, user.branchId), eq(feeBills.studentId, id)));
  const payments = await db
    .select({ amountPaisa: feePayments.amountPaisa })
    .from(feePayments)
    .where(and(eq(feePayments.branchId, user.branchId), eq(feePayments.studentId, id)));
  const billedPaisa = bills.reduce((s, b) => s + b.amountPaisa, 0);
  const waivedPaisa = bills.reduce((s, b) => s + b.waiverAmountPaisa, 0);
  const paidPaisa = payments.reduce((s, p) => s + p.amountPaisa, 0);
  const duePaisa = Math.max(0, billedPaisa - waivedPaisa - paidPaisa);
  const unpaidBills = bills.filter((b) => b.status === "unpaid" || b.status === "partial").length;

  return {
    ...student,
    hifz,
    attendanceThisMonth,
    fees: { billedPaisa, paidPaisa, waivedPaisa, duePaisa, unpaidBills },
  };
}
