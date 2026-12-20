/**
 * wifaq.ts — Wifaq registration / exam forms auto-filled from student records.
 *
 * The form is built from the student record: name, class, guardian
 * (father name + phone), mustahiq, DOB / B-Form / address, Hijri dates.
 * `missingWifaqFields` is the exact missing-info checklist — it lists
 * precisely which fields are missing per student, nothing else.
 *
 * Ustad masking (spec §7): B-Form / DOB / address are masked in the
 * SERVICE layer, never just hidden in the UI. Ustad has no Wifaq access
 * at all — listStudentsForWifaq returns [] for Ustad.
 */
import { and, asc, desc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { classes, students, wifaqForms } from "@/db/schema";
import type { Role } from "./auth";

export type WifaqFormType = "registration" | "exam";

export interface WifaqStudentInput {
  id: number;
  name: string | null;
  className: string | null;
  fatherName: string | null;
  guardianPhone: string | null;
  dob: string | null;
  bForm: string | null;
  address: string | null;
  isMustahiq: boolean;
  /** Hijri DOB as displayed, e.g. "15 Rajab 1447" — optional free text. */
  hijriDob?: string | null;
  admissionDate?: string | null;
}

export interface MissingField {
  key: string;
  labelUr: string;
}

/** Required fields for a Wifaq form, in checklist order. */
export const WIFAQ_REQUIRED_FIELDS: { key: keyof WifaqStudentInput; labelUr: string }[] = [
  { key: "name", labelUr: "طالب علم کا نام" },
  { key: "className", labelUr: "درجہ / کلاس" },
  { key: "fatherName", labelUr: "والد کا نام" },
  { key: "guardianPhone", labelUr: "سرپرست کا فون" },
  { key: "dob", labelUr: "تاریخ پیدائش" },
  { key: "bForm", labelUr: "ب فارم نمبر" },
  { key: "address", labelUr: "پتہ" },
];

/** Exactly which required fields are missing for this student (nothing else). */
export function missingWifaqFields(student: WifaqStudentInput): MissingField[] {
  const missing: MissingField[] = [];
  for (const field of WIFAQ_REQUIRED_FIELDS) {
    const value = student[field.key];
    if (value === null || value === undefined || String(value).trim() === "") {
      missing.push({ key: field.key, labelUr: field.labelUr });
    }
  }
  return missing;
}

export interface WifaqSnapshot {
  studentId: number;
  studentName: string | null;
  className: string | null;
  fatherName: string | null;
  guardianPhone: string | null;
  dob: string | null;
  hijriDob: string | null;
  bForm: string | null;
  address: string | null;
  isMustahiq: boolean;
  admissionDate: string | null;
  formType: WifaqFormType;
  examYear: number | null;
  hijriYear: string | null;
}

/** Build the auto-filled form snapshot + checklist for one student. */
export function buildWifaqFormData(
  student: WifaqStudentInput,
  formType: WifaqFormType,
  opts?: { examYear?: number | null; hijriYear?: string | null },
): { snapshot: WifaqSnapshot; missingFields: MissingField[]; complete: boolean } {
  const missingFields = missingWifaqFields(student);
  const snapshot: WifaqSnapshot = {
    studentId: student.id,
    studentName: student.name,
    className: student.className,
    fatherName: student.fatherName,
    guardianPhone: student.guardianPhone,
    dob: student.dob,
    hijriDob: student.hijriDob ?? null,
    bForm: student.bForm,
    address: student.address,
    isMustahiq: student.isMustahiq,
    admissionDate: student.admissionDate ?? null,
    formType,
    examYear: opts?.examYear ?? null,
    hijriYear: opts?.hijriYear ?? null,
  };
  return { snapshot, missingFields, complete: missingFields.length === 0 };
}

/** Mask B-Form / DOB / address for the Ustad role (service layer). */
export function maskWifaqForUstad(snapshot: WifaqSnapshot): WifaqSnapshot {
  return { ...snapshot, dob: "****", hijriDob: "****", bForm: "****", address: "****" };
}

/** Urdu share text for a Wifaq form (WhatsApp / copy). Auto-send does NOT exist — user sends it. */
export function wifaqShareText(madrasaName: string, snapshot: WifaqSnapshot): string {
  const lines = [
    `${madrasaName} — وفاق فارم (${snapshot.formType === "exam" ? "امتحان" : "داخلہ"})`,
    `نام: ${snapshot.studentName ?? "—"}`,
    `درجہ: ${snapshot.className ?? "—"}`,
    `والد: ${snapshot.fatherName ?? "—"}`,
    `سرپرست فون: ${snapshot.guardianPhone ?? "—"}`,
    `تاریخ پیدائش: ${snapshot.dob ?? "—"}${snapshot.hijriDob ? ` (ہجری: ${snapshot.hijriDob})` : ""}`,
    `ب فارم: ${snapshot.bForm ?? "—"}`,
    `پتہ: ${snapshot.address ?? "—"}`,
    `مستحق: ${snapshot.isMustahiq ? "جی ہاں" : "نہیں"}`,
  ];
  if (snapshot.examYear) lines.push(`امتحانی سال: ${snapshot.examYear}`);
  if (snapshot.hijriYear) lines.push(`ہجری سال: ${snapshot.hijriYear}`);
  return lines.join("\n");
}

/** One-tap WhatsApp link — canonical implementation in madrasa-helpers.ts, re-exported here. */
export { waMeLink } from "./madrasa-helpers";

// ---------------------------------------------------------------------------
// Database service (branch-scoped; Ustad gets nothing — spec §7).
// ---------------------------------------------------------------------------

export interface WifaqStudentRow extends WifaqStudentInput {
  missingFields: MissingField[];
}

/** Students with their Wifaq checklist status. Ustad → [] (no access). */
export async function listStudentsForWifaq(
  db: Db,
  branchId: number,
  role: Role,
): Promise<WifaqStudentRow[]> {
  if (role === "ustad") return [];
  const rows = await db
    .select({
      id: students.id,
      name: students.name,
      className: classes.name,
      fatherName: students.fatherName,
      guardianPhone: students.guardianPhone,
      dob: students.dob,
      bForm: students.bForm,
      address: students.address,
      isMustahiq: students.isMustahiq,
      admissionDate: students.admissionDate,
    })
    .from(students)
    .leftJoin(classes, eq(students.classId, classes.id))
    .where(and(eq(students.branchId, branchId), eq(students.status, "active")))
    .orderBy(asc(students.name));
  return rows.map((r) => {
    const input: WifaqStudentInput = { ...r, hijriDob: null };
    return { ...input, missingFields: missingWifaqFields(input) };
  });
}

export interface WifaqFormRow {
  id: number;
  studentId: number;
  studentName: string;
  formType: WifaqFormType;
  examYear: number | null;
  hijriYear: string | null;
  status: string;
  missingFields: MissingField[];
  snapshot: WifaqSnapshot;
  submittedDate: Date | null;
}

function parseMissing(raw: unknown): MissingField[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (f): f is MissingField =>
      typeof f === "object" && f !== null && typeof (f as MissingField).key === "string",
  );
}

/** All saved Wifaq forms for a branch (newest first). Ustad → []. */
export async function listWifaqForms(db: Db, branchId: number, role: Role): Promise<WifaqFormRow[]> {
  if (role === "ustad") return [];
  const rows = await db
    .select({
      id: wifaqForms.id,
      studentId: wifaqForms.studentId,
      studentName: students.name,
      formType: wifaqForms.formType,
      examYear: wifaqForms.examYear,
      hijriYear: wifaqForms.hijriYear,
      status: wifaqForms.status,
      missingFields: wifaqForms.missingFields,
      dataSnapshot: wifaqForms.dataSnapshot,
      submittedDate: wifaqForms.submittedDate,
    })
    .from(wifaqForms)
    .innerJoin(students, eq(wifaqForms.studentId, students.id))
    .where(eq(wifaqForms.branchId, branchId))
    .orderBy(desc(wifaqForms.createdAt));
  return rows.map((r) => ({
    id: r.id,
    studentId: r.studentId,
    studentName: r.studentName,
    formType: r.formType as WifaqFormType,
    examYear: r.examYear,
    hijriYear: r.hijriYear,
    status: r.status,
    missingFields: parseMissing(r.missingFields),
    snapshot: (r.dataSnapshot ?? {}) as WifaqSnapshot,
    submittedDate: r.submittedDate,
  }));
}

/** One saved form (branch-scoped). Ustad → null. */
export async function getWifaqForm(
  db: Db,
  branchId: number,
  formId: number,
  role: Role,
): Promise<WifaqFormRow | null> {
  if (role === "ustad") return null;
  const [row] = await db
    .select({
      id: wifaqForms.id,
      studentId: wifaqForms.studentId,
      studentName: students.name,
      formType: wifaqForms.formType,
      examYear: wifaqForms.examYear,
      hijriYear: wifaqForms.hijriYear,
      status: wifaqForms.status,
      missingFields: wifaqForms.missingFields,
      dataSnapshot: wifaqForms.dataSnapshot,
      submittedDate: wifaqForms.submittedDate,
    })
    .from(wifaqForms)
    .innerJoin(students, eq(wifaqForms.studentId, students.id))
    .where(and(eq(wifaqForms.branchId, branchId), eq(wifaqForms.id, formId)))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    studentId: row.studentId,
    studentName: row.studentName,
    formType: row.formType as WifaqFormType,
    examYear: row.examYear,
    hijriYear: row.hijriYear,
    status: row.status,
    missingFields: parseMissing(row.missingFields),
    snapshot: (row.dataSnapshot ?? {}) as WifaqSnapshot,
    submittedDate: row.submittedDate,
  };
}

/**
 * Save (or refresh) a Wifaq form for a student: rebuilds the snapshot from
 * the live student record, recomputes the missing checklist, and upserts
 * the draft. Submitting marks it submitted.
 */
export async function saveWifaqForm(
  db: Db,
  branchId: number,
  input: {
    studentId: number;
    formType: WifaqFormType;
    examYear?: number | null;
    hijriYear?: string | null;
    hijriDob?: string | null;
    submit?: boolean;
    notes?: string | null;
  },
): Promise<{ id: number; complete: boolean; missingFields: MissingField[] }> {
  const [student] = await db
    .select({
      id: students.id,
      name: students.name,
      className: classes.name,
      fatherName: students.fatherName,
      guardianPhone: students.guardianPhone,
      dob: students.dob,
      bForm: students.bForm,
      address: students.address,
      isMustahiq: students.isMustahiq,
      admissionDate: students.admissionDate,
    })
    .from(students)
    .leftJoin(classes, eq(students.classId, classes.id))
    .where(and(eq(students.branchId, branchId), eq(students.id, input.studentId)))
    .limit(1);
  if (!student) throw new Error("طالب علم نہیں ملا۔");

  const built = buildWifaqFormData(
    { ...student, hijriDob: input.hijriDob ?? null },
    input.formType,
    { examYear: input.examYear ?? null, hijriYear: input.hijriYear ?? null },
  );

  const [existing] = await db
    .select({ id: wifaqForms.id })
    .from(wifaqForms)
    .where(
      and(
        eq(wifaqForms.branchId, branchId),
        eq(wifaqForms.studentId, input.studentId),
        eq(wifaqForms.formType, input.formType),
      ),
    )
    .limit(1);

  const status = input.submit ? "submitted" : "draft";
  if (existing) {
    await db
      .update(wifaqForms)
      .set({
        examYear: input.examYear ?? null,
        hijriYear: input.hijriYear ?? null,
        status: status as "draft" | "submitted",
        missingFields: built.missingFields,
        dataSnapshot: built.snapshot,
        submittedDate: input.submit ? new Date() : null,
        notes: input.notes ?? null,
        updatedAt: new Date(),
      })
      .where(eq(wifaqForms.id, existing.id));
    return { id: existing.id, complete: built.complete, missingFields: built.missingFields };
  }
  const [created] = await db
    .insert(wifaqForms)
    .values({
      branchId,
      studentId: input.studentId,
      formType: input.formType,
      examYear: input.examYear ?? null,
      hijriYear: input.hijriYear ?? null,
      status: status as "draft" | "submitted",
      missingFields: built.missingFields,
      dataSnapshot: built.snapshot,
      submittedDate: input.submit ? new Date() : null,
      notes: input.notes ?? null,
    })
    .returning({ id: wifaqForms.id });
  return { id: created.id, complete: built.complete, missingFields: built.missingFields };
}
