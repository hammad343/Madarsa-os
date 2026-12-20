import { boolean, date, integer, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { feeBillStatusEnum, feeFrequencyEnum, paymentMethodEnum } from "./enums";
import { branches } from "./branches";
import { receipts } from "./receipts";
import { students } from "./students";
import { users } from "./users";

/** Fee heads — e.g. monthly tuition, admission, hostel, mess. Amount in paisa. */
export const feeHeads = pgTable("fee_heads", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 150 }).notNull(),
  amountPaisa: integer("amount_paisa").notNull(),
  frequency: feeFrequencyEnum("frequency").notNull().default("monthly"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Fee bills — one per (student, fee head, month). `waiverAmountPaisa`
 * with `zakatWaiver` true means a mustahiq student's fee covered from the
 * Zakat fund — the ONLY zakat→fee path, and it writes a zakat ledger
 * expense with purpose fee-waiver (see fund-rules.ts).
 */
export const feeBills = pgTable("fee_bills", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  studentId: integer("student_id")
    .notNull()
    .references(() => students.id, { onDelete: "cascade" }),
  feeHeadId: integer("fee_head_id")
    .notNull()
    .references(() => feeHeads.id, { onDelete: "restrict" }),
  month: integer("month").notNull(), // 1–12 Gregorian billing month
  year: integer("year").notNull(),
  hijriMonth: varchar("hijri_month", { length: 50 }),
  amountPaisa: integer("amount_paisa").notNull(),
  waiverAmountPaisa: integer("waiver_amount_paisa").notNull().default(0),
  waiverReason: text("waiver_reason"),
  zakatWaiver: boolean("zakat_waiver").notNull().default(false),
  status: feeBillStatusEnum("status").notNull().default("unpaid"),
  dueDate: date("due_date"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Fee payments — each payment against a bill; may link to a receipt. */
export const feePayments = pgTable("fee_payments", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  feeBillId: integer("fee_bill_id")
    .notNull()
    .references(() => feeBills.id, { onDelete: "cascade" }),
  studentId: integer("student_id")
    .notNull()
    .references(() => students.id, { onDelete: "cascade" }),
  amountPaisa: integer("amount_paisa").notNull(),
  paymentMethod: paymentMethodEnum("payment_method").notNull().default("cash"),
  receiptId: integer("receipt_id").references(() => receipts.id, { onDelete: "set null" }),
  paidDate: timestamp("paid_date", { withTimezone: true }).notNull().defaultNow(),
  receivedById: integer("received_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
