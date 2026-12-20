import { boolean, integer, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { paymentMethodEnum, receiptSeriesEnum } from "./enums";
import { branches } from "./branches";
import { donors } from "./donors";
import { funds } from "./funds";
import { users } from "./users";

/**
 * Receipts — numbered, per-fund-series. Serial is `SERIES-NUMBER`
 * (e.g. ZKT-0001, MSJ-0001). One receipt = one fund, one donor (optional),
 * one ledger income entry. `whatsappSent` tracks whether the wa.me receipt
 * was shared; auto-send needs the production backend and is NOT promised.
 */
export const receipts = pgTable(
  "receipts",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    fundId: integer("fund_id")
      .notNull()
      .references(() => funds.id, { onDelete: "restrict" }),
    donorId: integer("donor_id").references(() => donors.id, { onDelete: "set null" }),
    series: receiptSeriesEnum("series").notNull(),
    number: integer("number").notNull(),
    /** Human serial, e.g. "ZKT-0001". */
    serial: varchar("serial", { length: 30 }).notNull(),
    amountPaisa: integer("amount_paisa").notNull(),
    paymentMethod: paymentMethodEnum("payment_method").notNull().default("cash"),
    receivedDate: timestamp("received_date", { withTimezone: true }).notNull().defaultNow(),
    hijriDate: varchar("hijri_date", { length: 50 }),
    remarks: text("remarks"),
    whatsappSent: boolean("whatsapp_sent").notNull().default(false),
    createdById: integer("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("receipts_branch_series_number_unique").on(t.branchId, t.series, t.number)],
);
