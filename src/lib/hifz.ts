/**
 * hifz.ts — module C: Hifz entries (Sabaq / Sabqi / Manzil).
 *
 * Spec §2.7 / §3.9. One row per student per day per type — re-entering the
 * same type for the same student and day updates the existing entry
 * instead of duplicating it. Ustad may enter Hifz only for assigned
 * students; other roles follow the student visibility in students.ts.
 */
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { hifzEntries, students } from "@/db/schema";
import { ServiceError } from "./madrasa-helpers";
import type { CurrentUser } from "./auth";
import { getAssignedClassIds, getStudent } from "./students";
import { asIsoDate, isValidIsoDate, toHijriString, todayIsoDate } from "./madrasa-helpers";

export const hifzInputSchema = z.object({
  studentId: z.number().int().positive(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ درست نہیں۔")
    .optional(),
  type: z.enum(["sabaq", "sabqi", "manzil"]),
  sabaqFrom: z.string().trim().max(100).nullable().optional(),
  sabaqTo: z.string().trim().max(100).nullable().optional(),
  paraNumber: z.number().int().min(1).max(30).nullable().optional(),
  remarks: z.string().trim().nullable().optional(),
});

export type HifzInput = z.infer<typeof hifzInputSchema>;

export interface HifzEntryView {
  id: number;
  studentId: number;
  date: string;
  hijriDate: string | null;
  type: "sabaq" | "sabqi" | "manzil";
  sabaqFrom: string | null;
  sabaqTo: string | null;
  paraNumber: number | null;
  remarks: string | null;
}

/** Ustad may touch only students of their assigned classes. */
async function assertHifzAccess(db: Db, user: CurrentUser, studentId: number): Promise<void> {
  const student = await getStudent(user, studentId, db); // branch + assignment check
  if (user.role === "ustad") {
    const assigned = await getAssignedClassIds(db, user);
    if (student.classId === null || !assigned.includes(student.classId)) {
      throw new ServiceError("یہ طالب علم آپ کو تفویض نہیں ہوا۔");
    }
  }
}

function toView(row: typeof hifzEntries.$inferSelect): HifzEntryView {
  return {
    id: row.id,
    studentId: row.studentId,
    date: asIsoDate(row.date) ?? "",
    hijriDate: row.hijriDate,
    type: row.type,
    sabaqFrom: row.sabaqFrom,
    sabaqTo: row.sabaqTo,
    paraNumber: row.paraNumber,
    remarks: row.remarks,
  };
}

/** Add (or update, same student + day + type) a Hifz entry. */
export async function addHifzEntry(user: CurrentUser, raw: unknown, db: Db = getDb()): Promise<HifzEntryView> {
  const parsed = hifzInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "حفظ کی انٹری درست نہیں۔");
  }
  const input = parsed.data;
  if (input.date && !isValidIsoDate(input.date)) throw new ServiceError("تاریخ درست نہیں۔");
  const date = input.date ?? todayIsoDate();
  await assertHifzAccess(db, user, input.studentId);

  const [existing] = await db
    .select({ id: hifzEntries.id })
    .from(hifzEntries)
    .where(
      and(
        eq(hifzEntries.branchId, user.branchId),
        eq(hifzEntries.studentId, input.studentId),
        eq(hifzEntries.date, date),
        eq(hifzEntries.type, input.type),
      ),
    )
    .limit(1);

  const values = {
    sabaqFrom: input.sabaqFrom ?? null,
    sabaqTo: input.sabaqTo ?? null,
    paraNumber: input.paraNumber ?? null,
    remarks: input.remarks ?? null,
    markedById: user.id,
  };

  if (existing) {
    await db.update(hifzEntries).set(values).where(eq(hifzEntries.id, existing.id));
    const [row] = await db.select().from(hifzEntries).where(eq(hifzEntries.id, existing.id)).limit(1);
    return toView(row);
  }

  const [row] = await db
    .insert(hifzEntries)
    .values({
      branchId: user.branchId,
      studentId: input.studentId,
      date,
      hijriDate: toHijriString(date),
      type: input.type,
      ...values,
    })
    .returning();
  return toView(row);
}

/** Hifz history for one student, newest first. */
export async function listHifzEntries(
  user: CurrentUser,
  studentId: number,
  opts: { limit?: number } = {},
  db: Db = getDb(),
): Promise<HifzEntryView[]> {
  await assertHifzAccess(db, user, studentId);
  const rows = await db
    .select()
    .from(hifzEntries)
    .where(and(eq(hifzEntries.branchId, user.branchId), eq(hifzEntries.studentId, studentId)))
    .orderBy(desc(hifzEntries.date), desc(hifzEntries.id))
    .limit(opts.limit ?? 60);
  return rows.map(toView);
}

export interface HifzSummary {
  sabaq: number;
  sabqi: number;
  manzil: number;
  total: number;
  latest: HifzEntryView | null;
}

/** Counts per type + latest entry (shown on the student card). */
export async function hifzSummary(user: CurrentUser, studentId: number, db: Db = getDb()): Promise<HifzSummary> {
  const entries = await listHifzEntries(user, studentId, { limit: 1000 }, db);
  const summary: HifzSummary = { sabaq: 0, sabqi: 0, manzil: 0, total: entries.length, latest: entries[0] ?? null };
  for (const e of entries) summary[e.type] += 1;
  return summary;
}

/** All recent Hifz entries across the user's visible students (Hifz page feed). */
export async function listRecentHifz(user: CurrentUser, limit = 30, db: Db = getDb()): Promise<(HifzEntryView & { studentName: string })[]> {
  const rows = await db
    .select({
      id: hifzEntries.id,
      studentId: hifzEntries.studentId,
      date: hifzEntries.date,
      hijriDate: hifzEntries.hijriDate,
      type: hifzEntries.type,
      sabaqFrom: hifzEntries.sabaqFrom,
      sabaqTo: hifzEntries.sabaqTo,
      paraNumber: hifzEntries.paraNumber,
      remarks: hifzEntries.remarks,
      studentName: students.name,
      classId: students.classId,
    })
    .from(hifzEntries)
    .innerJoin(students, eq(hifzEntries.studentId, students.id))
    .where(eq(hifzEntries.branchId, user.branchId))
    .orderBy(desc(hifzEntries.date), desc(hifzEntries.id))
    .limit(limit * 3);

  let out = rows;
  if (user.role === "ustad") {
    const assigned = await getAssignedClassIds(db, user);
    out = rows.filter((r) => r.classId !== null && assigned.includes(r.classId));
  }
  return out.slice(0, limit).map((r) => ({
    id: r.id,
    studentId: r.studentId,
    date: asIsoDate(r.date) ?? "",
    hijriDate: r.hijriDate,
    type: r.type,
    sabaqFrom: r.sabaqFrom,
    sabaqTo: r.sabaqTo,
    paraNumber: r.paraNumber,
    remarks: r.remarks,
    studentName: r.studentName,
  }));
}
