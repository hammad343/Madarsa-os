import { boolean, date, integer, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { hifzTypeEnum, studentStatusEnum } from "./enums";
import { branches } from "./branches";
import { users } from "./users";

/** Classes (darja/shoba) — attendance is taken per class; each class has an assigned Ustad. */
export const classes = pgTable("classes", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(), // e.g. "Hifz", "Darja-e-Ula", "Tajweed"
  section: varchar("section", { length: 50 }),
  ustadId: integer("ustad_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Students — B-Form / DOB / address are sensitive: the Ustad role must
 * NOT see them (masked in the service layer). `isMustahiq` drives the
 * zakat fee waiver and the mustahiq-only mess waiver.
 */
export const students = pgTable("students", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  classId: integer("class_id").references(() => classes.id, { onDelete: "set null" }),
  name: varchar("name", { length: 200 }).notNull(),
  fatherName: varchar("father_name", { length: 200 }),
  guardianPhone: varchar("guardian_phone", { length: 30 }),
  dob: date("dob"),
  /** B-Form / CNIC number — sensitive, Ustad-masked. */
  bForm: varchar("b_form", { length: 30 }),
  address: text("address"),
  isMustahiq: boolean("is_mustahiq").notNull().default(false),
  admissionDate: date("admission_date"),
  status: studentStatusEnum("status").notNull().default("active"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Hifz entries — sabaq / sabqi / manzil, one row per student per day per type. */
export const hifzEntries = pgTable("hifz_entries", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  studentId: integer("student_id")
    .notNull()
    .references(() => students.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  hijriDate: varchar("hijri_date", { length: 50 }),
  type: hifzTypeEnum("type").notNull(),
  /** Sabaq range, e.g. "Para 3, Ruku 2" → stored as free text + para number. */
  sabaqFrom: varchar("sabaq_from", { length: 100 }),
  sabaqTo: varchar("sabaq_to", { length: 100 }),
  paraNumber: integer("para_number"),
  remarks: text("remarks"),
  markedById: integer("marked_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
