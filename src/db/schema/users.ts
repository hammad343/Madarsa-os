import { boolean, integer, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { roleEnum } from "./enums";
import { branches } from "./branches";

/**
 * Users — PIN logins. PINs are 4–6 digits, stored ONLY as a bcrypt hash.
 * Lockout: 5 wrong PINs → 15-minute lock (`lockedUntil`). The Muhtamim
 * user is created at first-run setup; other users are created by the
 * Muhtamim/Nazim from inside the app.
 */
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 200 }).notNull(),
  role: roleEnum("role").notNull(),
  /** bcrypt hash of the 4–6 digit PIN. Never store or log a raw PIN. */
  pinHash: text("pin_hash").notNull(),
  phone: varchar("phone", { length: 30 }),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Sessions — server-side sessions. The cookie holds `<id>.<hmac>`; the
 * server looks the id up here and checks expiry + the HMAC signature.
 * 30-day expiry, httpOnly cookie. Logging out deletes the row.
 */
export const sessions = pgTable("sessions", {
  id: serial("id").primaryKey(),
  branchId: integer("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "cascade" }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** SHA-256(SESSION_SECRET + ":" + secret) where the cookie holds `<id>.<secret>`. The raw secret is never stored. */
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
