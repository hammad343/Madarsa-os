/**
 * format.ts — SHARED helper (module D). Display formatting + Urdu labels
 * shared by the payroll / hostel / wifaq / reports pages.
 *
 * Amounts in the app are integer paisa (Rs * 100). Display is always whole
 * rupees with thousands separators, e.g. "Rs 23,065".
 */

/** Paisa → display string, e.g. 2306500 → "Rs 23,065". */
export function formatRs(paisa: number): string {
  const rs = Math.floor(paisa / 100);
  return `Rs ${rs.toLocaleString("en-PK")}`;
}

/** Whole rupees → paisa. */
export function rsToPaisa(rs: number): number {
  return Math.round(rs * 100);
}

/** Paisa → whole rupees (floored, for display). */
export function paisaToRs(paisa: number): number {
  return Math.floor(paisa / 100);
}

export const FUND_LABELS_UR: Record<string, string> = {
  zakat: "زکوٰۃ",
  sadqa: "صدقہ",
  fitrana: "فطرانہ",
  tameerat: "تعمیرات",
  umoomi: "عمومی",
  masjid_tameer: "تعمیر مسجد",
  masjid_umoomi: "مسجد عمومی",
  masjid_sadqa: "صدقہ مسجد",
};

export function fundLabelUr(code: string): string {
  return FUND_LABELS_UR[code] ?? code;
}

export const STAFF_ROLE_LABELS_UR: Record<string, string> = {
  ustad: "استاد",
  nazim: "ناظم",
  accountant: "اکاؤنٹنٹ",
  imam: "امام",
  muazzin: "موذن",
  khadim: "خادم",
  other: "دیگر",
};

export function staffRoleUr(role: string): string {
  return STAFF_ROLE_LABELS_UR[role] ?? role;
}

export const MESS_CATEGORY_LABELS_UR: Record<string, string> = {
  rashan: "راشن",
  gas: "گیس",
  bijli: "بجلی",
  cook: "باورچی",
  other: "دیگر",
};

export function messCategoryUr(category: string): string {
  return MESS_CATEGORY_LABELS_UR[category] ?? category;
}

export const ATTENDANCE_LABELS_UR: Record<string, string> = {
  present: "حاضر",
  absent: "غیر حاضر",
  leave: "چھٹی",
  half_day: "آدھا دن",
};

export function attendanceUr(status: string): string {
  return ATTENDANCE_LABELS_UR[status] ?? status;
}

/** Gregorian month names in Urdu (used in report / payroll month pickers). */
export const MONTH_NAMES_UR = [
  "جنوری",
  "فروری",
  "مارچ",
  "اپریل",
  "مئی",
  "جون",
  "جولائی",
  "اگست",
  "ستمبر",
  "اکتوبر",
  "نومبر",
  "دسمبر",
];

export function monthNameUr(month: number): string {
  return MONTH_NAMES_UR[month - 1] ?? String(month);
}

/** "2026-12-20" → "20 دسمبر 2026" (Gregorian, Urdu). Falls back to the raw string. */
export function formatDateUr(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!m) return dateStr;
  const [, y, mo, d] = m;
  return `${Number(d)} ${monthNameUr(Number(mo))} ${y}`;
}

/** Mask a sensitive value for the Ustad role (B-Form / DOB / address). */
export function maskSensitive(value: string | null | undefined): string {
  if (!value) return "—";
  return "****";
}
