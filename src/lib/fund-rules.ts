/**
 * fund-rules.ts — PURE domain rules for Madrasa OS fund separation.
 *
 * No database, no I/O, no imports from the app. Every fund movement in the
 * app (receipts, expenses, transfers, salaries, fee waivers) must pass
 * through these functions. The zakat lock is the core rule of the product:
 * zakat money NEVER mixes with general spending, salaries, construction,
 * or masjid money — on any path.
 *
 * Amounts elsewhere in the app are integer paisa (Rs * 100).
 */

/** Every fund in the system. Madrasa funds and masjid funds are separate worlds. */
export type FundCode =
  | "zakat"
  | "sadqa"
  | "fitrana"
  | "tameerat"
  | "umoomi"
  | "masjid_tameer"
  | "masjid_umoomi"
  | "masjid_sadqa";

export const MADRASA_FUND_CODES: FundCode[] = ["zakat", "sadqa", "fitrana", "tameerat", "umoomi"];
export const MASJID_FUND_CODES: FundCode[] = ["masjid_tameer", "masjid_umoomi", "masjid_sadqa"];
export const ALL_FUND_CODES: FundCode[] = [...MADRASA_FUND_CODES, ...MASJID_FUND_CODES];

/** What the money is being spent on. Keep in sync with the expense categories in the schema. */
export type ExpensePurpose =
  | "salary" // staff salary (madrasa or masjid staff, depending on the fund)
  | "general-transfer" // moving money out to the general pool
  | "masjid" // any masjid purpose paid from a madrasa fund
  | "electricity" // bijli (and pani/safai — general utilities)
  | "construction" // tameer / building work
  | "general" // general madrasa running expense
  | "student-welfare" // mustahiq student support (food, clothing, books)
  | "mustahiq-food" // mess/food for mustahiq students
  | "fee-waiver" // fee waived for a mustahiq student, covered from zakat
  | "books" // dars books / study material
  | "maintenance"; // general maintenance (non-construction)

export interface RuleResult {
  allowed: boolean;
  /** Human-readable reason in English; the UI translates to Urdu. Empty when allowed. */
  reason: string;
}

function deny(reason: string): RuleResult {
  return { allowed: false, reason };
}

function allow(): RuleResult {
  return { allowed: true, reason: "" };
}

export function isZakatFund(code: FundCode): boolean {
  return code === "zakat";
}

export function isMadrasaFund(code: FundCode): boolean {
  return MADRASA_FUND_CODES.includes(code);
}

export function isMasjidFund(code: FundCode): boolean {
  return MASJID_FUND_CODES.includes(code);
}

/**
 * May `purpose` be paid out of `fund`?
 *
 * Zakat lock: zakat may ONLY go to mustahiq welfare — student welfare,
 * mustahiq food, and mustahiq fee waivers. Everything else is rejected:
 * salary, general transfers, masjid, electricity, construction, general.
 *
 * Tameer lock: the construction fund pays for construction only — never
 * salary, never electricity/utilities, never general spending.
 *
 * Masjid Tameer lock: same — construction only, never masjid staff salary.
 */
export function canExpenseFromFund(fund: FundCode, purpose: ExpensePurpose): RuleResult {
  if (isZakatFund(fund)) {
    switch (purpose) {
      case "student-welfare":
      case "mustahiq-food":
      case "fee-waiver":
        return allow();
      case "salary":
        return deny("Zakat cannot pay salaries.");
      case "general-transfer":
        return deny("Zakat cannot be transferred to the general fund.");
      case "masjid":
        return deny("Zakat cannot be spent on the masjid.");
      case "electricity":
        return deny("Zakat cannot pay electricity/utilities.");
      case "construction":
        return deny("Zakat cannot pay for construction.");
      default:
        return deny("Zakat may only be spent on mustahiq welfare.");
    }
  }

  if (fund === "tameerat" || fund === "masjid_tameer") {
    if (purpose === "construction") return allow();
    if (purpose === "salary") return deny("The construction (Tameer) fund cannot pay salaries.");
    if (purpose === "electricity")
      return deny("The construction (Tameer) fund cannot pay electricity/utilities.");
    return deny("The construction (Tameer) fund pays for construction only.");
  }

  if (isMasjidFund(fund)) {
    // Masjid Umoomi / Masjid Sadqa: masjid running costs + masjid staff salary.
    if (purpose === "masjid") return deny("Use a masjid expense category, not a madrasa purpose.");
    return allow();
  }

  // Madrasa non-zakat, non-tameer funds (sadqa, fitrana, umoomi): general use.
  if (purpose === "masjid") return deny("Madrasa funds cannot be spent on the masjid.");
  if (purpose === "general-transfer") return allow();
  return allow();
}

/**
 * May money move from `from` fund to `to` fund?
 *
 * - Nothing ever leaves zakat, and nothing ever enters zakat (no mixing).
 * - Madrasa money and masjid money never cross — either direction.
 * - Masjid funds stay separate from each other as well.
 * - A fund cannot transfer to itself.
 */
export function canTransfer(from: FundCode, to: FundCode): RuleResult {
  if (from === to) return deny("Cannot transfer a fund to itself.");
  if (isZakatFund(from)) return deny("Nothing may be transferred out of the Zakat fund.");
  if (isZakatFund(to)) return deny("Nothing may be transferred into the Zakat fund.");
  if (isMadrasaFund(from) !== isMadrasaFund(to)) {
    return deny("Madrasa funds and masjid funds can never be mixed.");
  }
  if (isMasjidFund(from) && isMasjidFund(to)) {
    return deny("Masjid funds are kept separate from each other.");
  }
  return allow();
}

/** A fund balance may never go below zero — on any fund, ever. */
export function fundCanGoNegative(_fund: FundCode): boolean {
  return false;
}

/** Balance check in integer paisa: spending the full balance is fine, one paisa more is not. */
export function hasSufficientBalance(balancePaisa: number, amountPaisa: number): boolean {
  return amountPaisa >= 0 && balancePaisa - amountPaisa >= 0;
}

// ---------------------------------------------------------------------------
// FundRuleError — the ONE error type for every fund-rule rejection in the
// app (zakat lock, negative balance, bad transfer, missing fund). It used
// to exist twice (ledger.ts and masjid.ts, as separate classes, so an
// `instanceof` check in one API mapper missed the other's errors); this
// is now the single definition — ledger.ts and masjid.ts re-export it.
// `message` IS the Urdu rejection shown to the user; `urdu` is the same
// string, for callers that read that name.
// ---------------------------------------------------------------------------

export class FundRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FundRuleError";
  }
  /** The Urdu rejection message (same as `message`). */
  get urdu(): string {
    return this.message;
  }
}

// ---------------------------------------------------------------------------
// Pure display constants shared by server code AND client components.
// These live here (not in ledger.ts / receipts.ts) because those modules
// import the database — a client component importing them would drag `pg`
// into the browser bundle and break `next build`. Everything in this
// section is pure: no DB, no I/O, safe to import from "use client" files.
// ---------------------------------------------------------------------------

/** Urdu expense purpose list for the entry form + ledger list. */
export const EXPENSE_PURPOSES: { value: ExpensePurpose; labelUr: string }[] = [
  { value: "salary", labelUr: "تنخواہ" },
  { value: "general", labelUr: "عمومی خرچ" },
  { value: "electricity", labelUr: "بجلی / پانی" },
  { value: "construction", labelUr: "تعمیر" },
  { value: "maintenance", labelUr: "مرمت / دیکھ بھال" },
  { value: "books", labelUr: "کتابیں" },
  { value: "student-welfare", labelUr: "مستحق طلبہ کی مدد" },
  { value: "mustahiq-food", labelUr: "مستحق طلبہ کا کھانا / میس" },
  { value: "fee-waiver", labelUr: "فیس چھوٹ (زکوٰۃ سے)" },
];

export const PURPOSE_LABEL_UR: Record<string, string> = Object.fromEntries(
  EXPENSE_PURPOSES.map((p) => [p.value, p.labelUr]),
);

/** Receipt series per fund (spec §5): one series per fund, MSJ for all masjid funds. */
export const SERIES_BY_FUND: Record<FundCode, "ZKT" | "SDQ" | "FTR" | "TMR" | "GEN" | "MSJ"> = {
  zakat: "ZKT",
  sadqa: "SDQ",
  fitrana: "FTR",
  tameerat: "TMR",
  umoomi: "GEN",
  masjid_tameer: "MSJ",
  masjid_umoomi: "MSJ",
  masjid_sadqa: "MSJ",
};

export type ReceiptSeries = "ZKT" | "SDQ" | "FTR" | "TMR" | "GEN" | "MSJ";

export const SERIES_LABEL_UR: Record<ReceiptSeries, string> = {
  ZKT: "زکوٰۃ",
  SDQ: "صدقہ",
  FTR: "فطرانہ",
  TMR: "تعمیرات",
  GEN: "عمومی",
  MSJ: "مسجد",
};

/** "ZKT-0001" — series + zero-padded sequential number. */
export function formatSerial(series: ReceiptSeries, number: number): string {
  return `${series}-${String(number).padStart(4, "0")}`;
}
