import { date, integer, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { attendanceStatusEnum } from "./enums";
import { branches } from "./branches";
import { classes } from "./students";
import { staff } from "./staff";
import { students } from "./students";
import { users } from "./users";

/**
 * Student attendance — one row per (class, student, date). Status:
 * present / absent / leave / half_day. Leave is excluded from the %
 * (see src/lib/calculations.ts); <75% is flagged in the monthly report.
 * An absent mark enables the one-tap parent WhatsApp notice.
 */
export const attendance = pgTable(
  "attendance",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    classId: integer("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    studentId: integer("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    hijriDate: varchar("hijri_date", { length: 50 }),
    status: attendanceStatusEnum("status").notNull(),
    note: text("note"),
    markedById: integer("marked_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("attendance_class_student_date_unique").on(t.classId, t.studentId, t.date)],
);

/** Staff attendance — madrasa staff AND masjid staff (Imam/Muazzin/Khadim). Drives payroll deductions. */
export const staffAttendance = pgTable(
  "staff_attendance",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    staffId: integer("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    hijriDate: varchar("hijri_date", { length: 50 }),
    status: attendanceStatusEnum("status").notNull(),
    note: text("note"),
    markedById: integer("marked_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("staff_attendance_staff_date_unique").on(t.staffId, t.date)],
);
