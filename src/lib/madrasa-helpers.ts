/**
 * madrasa-helpers.ts — module C (Students / Hifz / Attendance / Fees)
 * shared helpers.
 *
 * Hijri display, Pakistani WhatsApp links, ISO-date utils. Pure functions
 * only — no DB, no I/O. Reuses the shared format helpers in format.ts
 * (formatRs, attendanceUr, monthNameUr) and the ledger helpers in
 * ledger.ts where money moves; this file only holds what those two do
 * not already provide.
 */
import type { Db } from "@/db";

/** Service error carrying an Urdu message the UI / API can show directly. */
export class ServiceError extends Error {
  /** Urdu message shown to the user. */
  readonly urduMessage: string;
  constructor(urduMessage: string) {
    super(urduMessage);
    this.name = "ServiceError";
    this.urduMessage = urduMessage;
  }
}

/** Drizzle transaction type, for helpers that run inside db.transaction(). */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** A live Db or a transaction — both run the same query builders. */
export type DbLike = Db | Tx;

/** Today as "YYYY-MM-DD" (local date). */
export function todayIsoDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** "2026-12-20" → true; anything else → false. */
export function isValidIsoDate(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return (
    !Number.isNaN(d.getTime()) &&
    d.getUTCFullYear() === Number(m[1]) &&
    d.getUTCMonth() + 1 === Number(m[2]) &&
    d.getUTCDate() === Number(m[3])
  );
}

/** Gregorian month → first/last ISO dates of that month (inclusive). */
export function monthRange(year: number, month: number): { start: string; end: string } {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

/**
 * Gregorian date → Hijri display string, e.g. "15 رجب 1447ھ".
 * Uses the built-in Islamic (Umm al-Qura) calendar — display only, never
 * used for logic. Falls back to the Gregorian string when the runtime
 * has no Islamic calendar data.
 */
export function toHijriString(date: Date | string): string {
  const d = typeof date === "string" ? new Date(`${date}T00:00:00Z`) : date;
  if (Number.isNaN(d.getTime())) return typeof date === "string" ? date : "";
  try {
    return new Intl.DateTimeFormat("ur-PK-u-ca-islamic-umalqura", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** Normalize a value read back from a `date` column (string or Date) to "YYYY-MM-DD". */
export function asIsoDate(value: unknown): string | null {
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  return null;
}

/**
 * Normalize a Pakistani phone number to international digits for wa.me:
 * "03206440633" → "923206440633", "923206440633" stays, "+92..." stays.
 * Returns null when nothing usable remains.
 */
export function normalizePkPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("92") && digits.length >= 11) return digits;
  if (digits.startsWith("0") && digits.length >= 11) return `92${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith("3")) return `92${digits}`;
  return digits;
}

/** One-tap WhatsApp link — opens WhatsApp with a ready message. NO auto-send (spec §8). */
export function waMeLink(phone: string | null | undefined, message: string): string | null {
  const to = normalizePkPhone(phone);
  if (!to) return null;
  return `https://wa.me/${to}?text=${encodeURIComponent(message)}`;
}

/** Absence alert text for a parent (Urdu). The user taps the link and sends it themselves. */
export function absenceMessageUr(studentName: string, dateIso: string, madrasaName?: string): string {
  const where = madrasaName ? ` (${madrasaName})` : "";
  return `السلام علیکم! آپ کے بچے ${studentName} آج ${dateIso} کو مدرسے میں غیر حاضر رہے ہیں${where}۔ براہ کرم مطلع فرمائیں کہ بچہ کیوں نہیں آیا۔ شکریہ۔`;
}

/**
 * Masjid receipt share text (wa.me message). Decided during build
 * (spec §8: format is a SPEC GAP). Pure text builder — lives here (not
 * in masjid.ts) so the client-side receipt form can import it without
 * dragging the masjid service module (and its DB imports) into the
 * browser bundle.
 */
export function masjidReceiptWhatsAppText(input: {
  madrasaName: string;
  serial: string;
  donorName: string;
  fundNameUr: string;
  amountRs: number;
  date: string;
}): string {
  return (
    `السلام علیکم ${input.donorName} صاحب،\n` +
    `${input.madrasaName} — مسجد کی رسید ${input.serial}\n` +
    `فنڈ: ${input.fundNameUr}\n` +
    `رقم: Rs ${input.amountRs.toLocaleString("en-US")}\n` +
    `تاریخ: ${input.date}\n` +
    `جزاک اللہ خیراً`
  );
}
