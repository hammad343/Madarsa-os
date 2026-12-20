import { boolean, date, integer, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { advanceStatusEnum, payrollStatusEnum, staffRoleEnum } from "./enums";
import { branches } from "./branches";

/**
 * Staff — madrasa staff (Ustad/Nazim/Accountant) and masjid staff
 * (Imam/Muazzin/Khadim). `isMasjidStaff` keeps masjid payroll out of
 * madrasa salary reports. Salary in paisa per month.
 */
export const staff = pgTable("staff", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 200 }).notNull(),
  role: staffRoleEnum("role").notNull(),
  phone: varchar("phone", { length: 30 }),
  salaryPaisa: integer("salary_paisa").notNull().default(0),
  joiningDate: date("joining_date"),
  isMasjidStaff: boolean("is_masjid_staff").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Salary advances — deducted from later payroll (see payroll.advanceDeductionPaisa). */
export const salaryAdvances = pgTable("salary_advances", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  staffId: integer("staff_id")
    .notNull()
    .references(() => staff.id, { onDelete: "cascade" }),
  amountPaisa: integer("amount_paisa").notNull(),
  recoveredPaisa: integer("recovered_paisa").notNull().default(0),
  date: date("date").notNull(),
  reason: text("reason"),
  status: advanceStatusEnum("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Payroll — one row per (staff, month). Net pay is computed with
 * computeNetPay() in src/lib/calculations.ts:
 * base − attendance deduction − advance deduction − other deductions.
 * A payroll row for madrasa staff must NEVER be funded from zakat
 * (fund-rules.ts rejects zakat→salary on every path).
 */
export const payroll = pgTable("payroll", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  staffId: integer("staff_id")
    .notNull()
    .references(() => staff.id, { onDelete: "cascade" }),
  month: integer("month").notNull(),
  year: integer("year").notNull(),
  baseSalaryPaisa: integer("base_salary_paisa").notNull(),
  attendanceDeductionPaisa: integer("attendance_deduction_paisa").notNull().default(0),
  advanceDeductionPaisa: integer("advance_deduction_paisa").notNull().default(0),
  otherDeductionPaisa: integer("other_deduction_paisa").notNull().default(0),
  netPayPaisa: integer("net_pay_paisa").notNull(),
  status: payrollStatusEnum("status").notNull().default("draft"),
  paidDate: date("paid_date"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Payslips — issued record for a payroll row (numbered, printable). */
export const payslips = pgTable("payslips", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  payrollId: integer("payroll_id")
    .notNull()
    .references(() => payroll.id, { onDelete: "cascade" }),
  slipNo: varchar("slip_no", { length: 30 }).notNull(),
  issuedDate: date("issued_date").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
