import bcrypt from "bcryptjs";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { sessions, users } from "@/db/schema";

export const SESSION_COOKIE = "madrasa_session";
/** 30 days, in seconds. */
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const MAX_PIN_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;

export type Role = "muhtamim" | "nazim" | "ustad" | "accountant";

export interface CurrentUser {
  id: number;
  branchId: number;
  name: string;
  role: Role;
}

export class UnauthorizedError extends Error {
  constructor(message = "Not signed in.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends Error {
  constructor(message = "Not allowed for this role.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** PINs are 4–6 digits, nothing else. */
export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

export async function hashPin(pin: string): Promise<string> {
  return bcrypt.hash(pin, 12);
}

export async function verifyPin(pin: string, pinHash: string): Promise<boolean> {
  return bcrypt.compare(pin, pinHash);
}

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error("SESSION_SECRET is not set. Copy .env.example to .env.local and fill it in.");
  }
  return secret;
}

/**
 * Cookie value: `<sessionId>.<randomSecret>`. The DB stores only
 * SHA-256(secret) (plus SESSION_SECRET as a pepper) — a leaked DB row
 * alone cannot mint a cookie, and a leaked cookie can be revoked by
 * deleting its row.
 */
export async function createSession(userId: number, branchId: number): Promise<string> {
  const db = getDb();
  const secret = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  const [row] = await db
    .insert(sessions)
    .values({ branchId, userId, tokenHash: "pending", expiresAt })
    .returning({ id: sessions.id });
  const tokenHash = createHash("sha256")
    .update(`${sessionSecret()}:${secret}`)
    .digest("hex");
  await db.update(sessions).set({ tokenHash }).where(eq(sessions.id, row.id));
  return `${row.id}.${secret}`;
}

function parseSessionToken(token: string): { id: number; secret: string } | null {
  const [idPart, secret] = token.split(".");
  if (!idPart || !secret) return null;
  const id = Number(idPart);
  if (!Number.isInteger(id) || id <= 0) return null;
  return { id, secret };
}

function tokenMatches(secret: string, storedHash: string): boolean {
  const hash = createHash("sha256").update(`${sessionSecret()}:${secret}`).digest("hex");
  const a = Buffer.from(hash);
  const b = Buffer.from(storedHash);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function destroySession(token: string): Promise<void> {
  const parsed = parseSessionToken(token);
  if (!parsed) return;
  await getDb().delete(sessions).where(eq(sessions.id, parsed.id));
}

/**
 * Read the current user from the session cookie. Returns null when there
 * is no session, it expired, or the signature is bad. NEVER trust the
 * client: every data endpoint must call requireUser() / requireRole().
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const parsed = parseSessionToken(token);
  if (!parsed) return null;

  const db = getDb();
  const [row] = await db
    .select({
      sessionId: sessions.id,
      tokenHash: sessions.tokenHash,
      expiresAt: sessions.expiresAt,
      userId: users.id,
      branchId: users.branchId,
      name: users.name,
      role: users.role,
      isActive: users.isActive,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, parsed.id), eq(sessions.userId, users.id)))
    .limit(1);
  if (!row) return null;
  if (!tokenMatches(parsed.secret, row.tokenHash)) return null;
  if (row.expiresAt.getTime() < Date.now()) return null;
  if (!row.isActive) return null;
  return { id: row.userId, branchId: row.branchId, name: row.name, role: row.role as Role };
}

/** Reject unauthenticated access. Use at the top of every page / route handler that serves data. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

/** Reject access unless the user holds one of the given roles. */
export async function requireRole(...roles: Role[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) throw new ForbiddenError();
  return user;
}

/** Is this user currently locked out from wrong PINs? */
export function isLockedOut(user: { lockedUntil: Date | null }): boolean {
  return !!user.lockedUntil && user.lockedUntil.getTime() > Date.now();
}

/** Minutes left on a lockout (0 when not locked). */
export function lockoutMinutesLeft(user: { lockedUntil: Date | null }): number {
  if (!user.lockedUntil) return 0;
  return Math.max(0, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000));
}

/** Cookie options shared by login + setup. httpOnly, 30-day, same-site lax. */
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
