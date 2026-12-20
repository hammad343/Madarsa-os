import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { fundCodeEnum, fundKindEnum, ledgerTypeEnum, receiptSeriesEnum } from "./enums";
import { branches } from "./branches";
import { users } from "./users";

/**
 * Funds — one row per fund per branch. Madrasa funds: zakat, sadqa,
 * fitrana, tameerat, umoomi. Masjid funds: masjid_tameer, masjid_umoomi,
 * masjid_sadqa. Amounts are integer PAISA (Rs * 100) — never floats.
 * `isZakat` is the lock flag: the app must run every zakat movement
 * through src/lib/fund-rules.ts. Balances are derived from ledger entries;
 * `openingBalancePaisa` is the Week-0 opening figure from the register.
 */
export const funds = pgTable(
  "funds",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    kind: fundKindEnum("kind").notNull(),
    code: fundCodeEnum("code").notNull(),
    nameUr: varchar("name_ur", { length: 100 }).notNull(),
    nameEn: varchar("name_en", { length: 100 }).notNull(),
    openingBalancePaisa: integer("opening_balance_paisa").notNull().default(0),
    isZakat: boolean("is_zakat").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("funds_branch_code_unique").on(t.branchId, t.code)],
);

/**
 * Ledger entries — the single audited money trail. Every receipt, expense
 * and transfer writes here. `amountPaisa` is signed by `type` (income adds,
 * expense subtracts); a transfer writes TWO rows (out of one fund, into
 * another) linked by `transferGroupId`. A fund balance is
 * openingBalance + sum(income) − sum(expense) and must never go negative —
 * enforced in the service layer via hasSufficientBalance().
 */
export const ledgerEntries = pgTable("ledger_entries", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  fundId: integer("fund_id")
    .notNull()
    .references(() => funds.id, { onDelete: "restrict" }),
  type: ledgerTypeEnum("type").notNull(),
  /** Integer paisa, always positive; direction comes from `type`. */
  amountPaisa: integer("amount_paisa").notNull(),
  /** Free category, e.g. salary / bijli / rashan / construction / fee-waiver. */
  category: varchar("category", { length: 100 }),
  description: text("description"),
  /** What created this entry: receipt | expense | transfer | fee_payment | payroll | mess. */
  referenceType: varchar("reference_type", { length: 50 }),
  referenceId: integer("reference_id"),
  /** Links the two rows of one transfer. */
  transferGroupId: varchar("transfer_group_id", { length: 50 }),
  date: timestamp("date", { withTimezone: true }).notNull().defaultNow(),
  /** Hijri date as displayed, e.g. "15 Rajab 1447". Stored as text — Hijri conversion is display-only. */
  hijriDate: varchar("hijri_date", { length: 50 }),
  createdById: integer("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Receipt counters — atomic per-series numbering. One row per
 * (branch, series); the next receipt number is lastNumber + 1, bumped in
 * the same transaction that creates the receipt. Series: ZKT/SDQ/FTR/TMR/
 * GEN for madrasa funds, MSJ for masjid.
 */
export const receiptCounters = pgTable(
  "receipt_counters",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    series: receiptSeriesEnum("series").notNull(),
    lastNumber: integer("last_number").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("receipt_counters_branch_series_unique").on(t.branchId, t.series)],
);
