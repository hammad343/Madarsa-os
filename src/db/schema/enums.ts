import { pgEnum } from "drizzle-orm/pg-core";

/** Staff / login roles. Muhtamim is created once at first-run setup. */
export const roleEnum = pgEnum("role", ["muhtamim", "nazim", "ustad", "accountant"]);

/** Madrasa funds vs masjid funds — never mixed (see src/lib/fund-rules.ts). */
export const fundKindEnum = pgEnum("fund_kind", ["madrasa", "masjid"]);

export const fundCodeEnum = pgEnum("fund_code", [
  "zakat",
  "sadqa",
  "fitrana",
  "tameerat",
  "umoomi",
  "masjid_tameer",
  "masjid_umoomi",
  "masjid_sadqa",
]);

/** Numbered receipt series — one series per fund family. */
export const receiptSeriesEnum = pgEnum("receipt_series", ["ZKT", "SDQ", "FTR", "TMR", "GEN", "MSJ"]);

export const ledgerTypeEnum = pgEnum("ledger_type", ["income", "expense", "transfer"]);

export const paymentMethodEnum = pgEnum("payment_method", ["cash", "jazzcash", "easypaisa", "bank"]);

export const attendanceStatusEnum = pgEnum("attendance_status", ["present", "absent", "leave", "half_day"]);

export const hifzTypeEnum = pgEnum("hifz_type", ["sabaq", "sabqi", "manzil"]);

export const studentStatusEnum = pgEnum("student_status", ["active", "left", "graduated"]);

export const feeBillStatusEnum = pgEnum("fee_bill_status", ["unpaid", "partial", "paid", "waived"]);

export const feeFrequencyEnum = pgEnum("fee_frequency", ["monthly", "annual", "one_time"]);

export const staffRoleEnum = pgEnum("staff_role", [
  "ustad",
  "nazim",
  "accountant",
  "imam",
  "muazzin",
  "khadim",
  "other",
]);

export const payrollStatusEnum = pgEnum("payroll_status", ["draft", "paid"]);

export const advanceStatusEnum = pgEnum("advance_status", ["open", "recovered", "written_off"]);

export const pledgeFrequencyEnum = pgEnum("pledge_frequency", ["monthly", "one_time"]);

export const pledgeStatusEnum = pgEnum("pledge_status", ["active", "fulfilled", "cancelled"]);

export const wifaqFormTypeEnum = pgEnum("wifaq_form_type", ["registration", "exam"]);

export const wifaqFormStatusEnum = pgEnum("wifaq_form_status", ["draft", "submitted"]);

export const noticeAudienceEnum = pgEnum("notice_audience", ["all", "staff", "students"]);

export const masjidExpenseCategoryEnum = pgEnum("masjid_expense_category", [
  "bijli",
  "pani",
  "safai",
  "maintenance",
  "construction",
  "other",
]);

export const messExpenseCategoryEnum = pgEnum("mess_expense_category", [
  "rashan",
  "gas",
  "bijli",
  "cook",
  "other",
]);
