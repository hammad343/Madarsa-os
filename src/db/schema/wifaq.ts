import { integer, jsonb, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { wifaqFormStatusEnum, wifaqFormTypeEnum } from "./enums";
import { branches } from "./branches";
import { students } from "./students";

/**
 * Wifaq forms — registration / exam forms auto-filled from the student
 * record (Hijri dates, guardian, class, mustahiq, DOB/B-Form/address).
 * `dataSnapshot` is the filled form as submitted; `missingFields` is the
 * checklist of what is still missing (e.g. ["b_form", "dob"]).
 * B-Form/DOB/address in the snapshot are sensitive — Ustad-masked.
 */
export const wifaqForms = pgTable("wifaq_forms", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  studentId: integer("student_id")
    .notNull()
    .references(() => students.id, { onDelete: "cascade" }),
  formType: wifaqFormTypeEnum("form_type").notNull(),
  examYear: integer("exam_year"),
  hijriYear: varchar("hijri_year", { length: 20 }),
  status: wifaqFormStatusEnum("status").notNull().default("draft"),
  missingFields: jsonb("missing_fields").notNull().default([]),
  dataSnapshot: jsonb("data_snapshot").notNull().default({}),
  submittedDate: timestamp("submitted_date", { withTimezone: true }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
