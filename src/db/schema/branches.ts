import { boolean, integer, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Branches — one row per madrasa branch. Branch 1 is the home branch,
 * created at first-run setup together with the Muhtamim user (same
 * transaction — see src/lib/setup.ts). Every other table carries branchId.
 */
export const branches = pgTable("branches", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 200 }).notNull(),
  city: varchar("city", { length: 100 }),
  address: text("address"),
  phone: varchar("phone", { length: 30 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Settings — one row per branch. `isSetupComplete` is the first-run gate:
 * once true, the /setup flow is closed forever. Created in the SAME
 * transaction as the branch and the Muhtamim user, so there is never a
 * window where data exists without an owner (the demo's owner-gate bypass).
 */
export const settings = pgTable("settings", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  madrasaName: varchar("madrasa_name", { length: 200 }).notNull(),
  muhtamimName: varchar("muhtamim_name", { length: 200 }).notNull(),
  /** Hijri year start month (1 = Muharram … 10 = Shawwal). Academic year runs Shawwal–Shaban. */
  hijriYearStartMonth: integer("hijri_year_start_month").notNull().default(10),
  currency: varchar("currency", { length: 10 }).notNull().default("PKR"),
  isSetupComplete: boolean("is_setup_complete").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
