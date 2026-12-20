import { boolean, integer, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { pledgeFrequencyEnum, pledgeStatusEnum } from "./enums";
import { branches } from "./branches";
import { funds } from "./funds";

/** Donors — donor CRM: contact, history (via receipts), pledges, monthly statements. */
export const donors = pgTable("donors", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 200 }).notNull(),
  phone: varchar("phone", { length: 30 }),
  address: text("address"),
  notes: text("notes"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Pledges — a donor's recurring or one-time commitment to a fund. */
export const donorPledges = pgTable("donor_pledges", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  donorId: integer("donor_id")
    .notNull()
    .references(() => donors.id, { onDelete: "cascade" }),
  fundId: integer("fund_id")
    .notNull()
    .references(() => funds.id, { onDelete: "restrict" }),
  amountPaisa: integer("amount_paisa").notNull(),
  frequency: pledgeFrequencyEnum("frequency").notNull().default("monthly"),
  /** Day of month the pledge falls due (monthly pledges). */
  dueDay: integer("due_day"),
  status: pledgeStatusEnum("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
