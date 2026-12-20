/**
 * money.ts — shared amount parsing for the Money modules (ledger,
 * receipts, donors). Display formatting lives in src/lib/format.ts
 * (formatRs / paisaToRs / fundLabelUr) — this file only parses user
 * input into integer paisa. Amounts are INTEGER PAISA (Rs * 100) — never
 * floats for money.
 */

/**
 * Rupees input (number or string, e.g. 5000 or "5,000.50") → integer
 * paisa. Returns null when the input is not a positive amount with at
 * most 2 decimal places.
 */
export function parseRsAmount(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.round(value * 100);
  }
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/,/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
    const paisa = Math.round(Number(trimmed) * 100);
    return paisa > 0 ? paisa : null;
  }
  return null;
}
