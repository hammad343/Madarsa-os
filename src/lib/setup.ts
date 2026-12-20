import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, funds, settings, users } from "@/db/schema";
import { createSession, hashPin, isValidPin, verifyPin } from "./auth";

export class SetupAlreadyCompleteError extends Error {
  constructor() {
    super("Setup is already complete.");
    this.name = "SetupAlreadyCompleteError";
  }
}

/** The eight funds every branch starts with. */
export const DEFAULT_FUNDS = [
  { kind: "madrasa", code: "zakat", nameUr: "زکوٰۃ", nameEn: "Zakat", isZakat: true },
  { kind: "madrasa", code: "sadqa", nameUr: "صدقہ", nameEn: "Sadqa", isZakat: false },
  { kind: "madrasa", code: "fitrana", nameUr: "فطرانہ", nameEn: "Fitrana", isZakat: false },
  { kind: "madrasa", code: "tameerat", nameUr: "تعمیرات", nameEn: "Tameerat (Construction)", isZakat: false },
  { kind: "madrasa", code: "umoomi", nameUr: "عمومی", nameEn: "Umoomi (General)", isZakat: false },
  { kind: "masjid", code: "masjid_tameer", nameUr: "تعمیر مسجد", nameEn: "Masjid Tameer", isZakat: false },
  { kind: "masjid", code: "masjid_umoomi", nameUr: "مسجد عمومی", nameEn: "Masjid Umoomi", isZakat: false },
  { kind: "masjid", code: "masjid_sadqa", nameUr: "صدقہ مسجد", nameEn: "Masjid Sadqa", isZakat: false },
] as const;

export interface SetupInput {
  madrasaName: string;
  muhtamimName: string;
  pin: string;
  city?: string;
}

/** Has first-run setup been completed (for any branch)? */
export async function isSetupComplete(): Promise<boolean> {
  const db = getDb();
  const rows = await db.select({ isSetupComplete: settings.isSetupComplete }).from(settings).limit(1);
  return rows.length > 0 && rows[0].isSetupComplete === true;
}

/**
 * First-run setup — ONE transaction, no exceptions:
 * branch 1 + settings row (isSetupComplete = true) + the 8 default funds
 * + the Muhtamim user (PIN hashed). If any step fails, nothing is written,
 * so there is never a window where the app has data but no owner — the
 * bypass the demo had before PINs were set cannot happen here.
 *
 * Returns the signed session cookie value for the new Muhtamim.
 */
export async function runFirstSetup(input: SetupInput): Promise<{ branchId: number; userId: number; token: string }> {
  if (!input.madrasaName.trim()) throw new Error("Madrasa name is required.");
  if (!input.muhtamimName.trim()) throw new Error("Muhtamim name is required.");
  if (!isValidPin(input.pin)) throw new Error("PIN must be 4–6 digits.");

  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const existing = await tx.select({ id: settings.id }).from(settings).limit(1);
    if (existing.length > 0) throw new SetupAlreadyCompleteError();

    const [branch] = await tx
      .insert(branches)
      .values({ name: input.madrasaName.trim(), city: input.city?.trim() || null })
      .returning({ id: branches.id });

    await tx.insert(settings).values({
      branchId: branch.id,
      madrasaName: input.madrasaName.trim(),
      muhtamimName: input.muhtamimName.trim(),
      isSetupComplete: true,
    });

    for (const fund of DEFAULT_FUNDS) {
      await tx.insert(funds).values({
        branchId: branch.id,
        kind: fund.kind as "madrasa" | "masjid",
        code: fund.code as
          | "zakat"
          | "sadqa"
          | "fitrana"
          | "tameerat"
          | "umoomi"
          | "masjid_tameer"
          | "masjid_umoomi"
          | "masjid_sadqa",
        nameUr: fund.nameUr,
        nameEn: fund.nameEn,
        isZakat: fund.isZakat,
      });
    }

    const pinHash = await hashPin(input.pin);
    const [user] = await tx
      .insert(users)
      .values({
        branchId: branch.id,
        name: input.muhtamimName.trim(),
        role: "muhtamim",
        pinHash,
      })
      .returning({ id: users.id });

    return { branchId: branch.id, userId: user.id };
  });

  const token = await createSession(result.userId, result.branchId);
  return { ...result, token };
}

/** Login with a PIN: checks the lockout, verifies the hash, resets failures on success. */
export async function loginWithPin(
  userId: number,
  pin: string,
): Promise<{ ok: true; userId: number; branchId: number } | { ok: false; reason: string; lockedMinutesLeft?: number }> {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || !user.isActive) return { ok: false, reason: "User not found." };

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    const left = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
    return { ok: false, reason: `Locked. Try again in ${left} minutes.`, lockedMinutesLeft: left };
  }

  const valid = await verifyPin(pin, user.pinHash);
  if (!valid) {
    const attempts = user.failedAttempts + 1;
    const locked = attempts >= 5;
    await db
      .update(users)
      .set({
        failedAttempts: locked ? 0 : attempts,
        lockedUntil: locked ? new Date(Date.now() + 15 * 60 * 1000) : null,
      })
      .where(eq(users.id, user.id));
    return locked
      ? { ok: false, reason: "Too many wrong PINs. Locked for 15 minutes.", lockedMinutesLeft: 15 }
      : { ok: false, reason: `Wrong PIN. ${5 - attempts} tries left.` };
  }

  await db
    .update(users)
    .set({ failedAttempts: 0, lockedUntil: null })
    .where(eq(users.id, user.id));
  return { ok: true, userId: user.id, branchId: user.branchId };
}
