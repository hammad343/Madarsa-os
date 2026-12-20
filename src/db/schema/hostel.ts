import { date, integer, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { messExpenseCategoryEnum } from "./enums";
import { branches } from "./branches";
import { funds } from "./funds";
import { students } from "./students";
import { users } from "./users";

/** Hostel rooms. */
export const hostelRooms = pgTable("hostel_rooms", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  roomNo: varchar("room_no", { length: 50 }).notNull(),
  capacity: integer("capacity").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Hostel assignments — which student sleeps in which room, and when. */
export const hostelAssignments = pgTable("hostel_assignments", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  studentId: integer("student_id")
    .notNull()
    .references(() => students.id, { onDelete: "cascade" }),
  roomId: integer("room_id")
    .notNull()
    .references(() => hostelRooms.id, { onDelete: "cascade" }),
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Mess expenses — rashan/gas/bijli/cook. Funded from a madrasa fund
 * (never zakat for non-mustahiq food; mustahiq food from zakat uses
 * purpose mustahiq-food). Mustahiq students get a zakat mess waiver.
 */
export const messExpenses = pgTable("mess_expenses", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  fundId: integer("fund_id")
    .notNull()
    .references(() => funds.id, { onDelete: "restrict" }),
  category: messExpenseCategoryEnum("category").notNull(),
  amountPaisa: integer("amount_paisa").notNull(),
  date: date("date").notNull(),
  description: text("description"),
  paidById: integer("paid_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
