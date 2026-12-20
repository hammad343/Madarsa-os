import { date, integer, pgTable, serial, text, time, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { masjidExpenseCategoryEnum } from "./enums";
import { branches } from "./branches";
import { funds } from "./funds";
import { users } from "./users";

/**
 * Masjid expenses — bijli / pani / safai / maintenance / construction.
 * Paid ONLY from masjid funds (masjid_tameer for construction, masjid_umoomi
 * for the rest). Madrasa funds — and zakat above all — can never pay these.
 * Masjid receipts use the MSJ series (see receipts table).
 */
export const masjidExpenses = pgTable("masjid_expenses", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  fundId: integer("fund_id")
    .notNull()
    .references(() => funds.id, { onDelete: "restrict" }),
  category: masjidExpenseCategoryEnum("category").notNull(),
  amountPaisa: integer("amount_paisa").notNull(),
  date: date("date").notNull(),
  description: text("description"),
  paidById: integer("paid_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Namaz timings — one row per (branch, date): five daily prayers plus the
 * Jumu'ah time/khateeb. Editable by Muhtamim/Nazim; Ustad sees timings only.
 */
export const namazTimings = pgTable(
  "namaz_timings",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    fajr: time("fajr"),
    zuhr: time("zuhr"),
    asr: time("asr"),
    maghrib: time("maghrib"),
    isha: time("isha"),
    jumuahTime: time("jumuah_time"),
    jumuahKhateeb: varchar("jumuah_khateeb", { length: 200 }),
    updatedById: integer("updated_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("namaz_timings_branch_date_unique").on(t.branchId, t.date)],
);
