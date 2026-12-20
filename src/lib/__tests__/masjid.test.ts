import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newDb } from "pg-mem";
import {
  computeFundBalances,
  filterByBranch,
  formatMasjidSerial,
  madrasaTotals,
  masjidAccessForRole,
  masjidReceiptWhatsAppText,
  masjidTotals,
  validateMasjidExpense,
  validateMasjidReceiptFund,
  validateMasjidSalaryFund,
  validateMasjidTransfer,
  waMeLink,
  isValidPrayerTime,
} from "../masjid";
import type { FundCode } from "../fund-rules";

/**
 * Masjid module tests (module E). Pure rule tests run without a database;
 * the pg-mem section runs the REAL generated migration with raw SQL
 * (drizzle + pg-mem cannot run together — see tests/schema.test.ts, which
 * uses the same pattern).
 *
 * Spec refs: §4 rules #4–#9, §6.4 (masjid Rs 18,968 separation), §6.6
 * (branch separation), §7 (ustad sees timings only).
 */

describe("zakat → masjid is blocked on all four paths", () => {
  it("receipt: zakat → masjid receipt REJECTED", () => {
    const r = validateMasjidReceiptFund("zakat");
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("زکوٰۃ");
  });

  it("transfer: zakat → masjid transfer REJECTED", () => {
    const r = validateMasjidTransfer("zakat", "masjid_umoomi");
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("زکوٰۃ");
  });

  it("expense: zakat → masjid expense REJECTED", () => {
    const r = validateMasjidExpense("zakat", "bijli");
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("زکوٰۃ");
  });

  it("salary: zakat → masjid salary REJECTED", () => {
    const r = validateMasjidSalaryFund("zakat");
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("زکوٰۃ");
  });

  it("madrasa funds may not fund masjid receipts either", () => {
    for (const code of ["sadqa", "fitrana", "tameerat", "umoomi"] as FundCode[]) {
      expect(validateMasjidReceiptFund(code).allowed).toBe(false);
      expect(validateMasjidExpense(code, "pani").allowed).toBe(false);
      expect(validateMasjidSalaryFund(code).allowed).toBe(false);
    }
  });
});

describe("masjid fund locks", () => {
  it("salary from Tameer (masjid_tameer) REJECTED", () => {
    const r = validateMasjidSalaryFund("masjid_tameer");
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("تعمیر");
  });

  it("salary from Masjid Sadqa REJECTED — only Masjid Umoomi pays salaries", () => {
    expect(validateMasjidSalaryFund("masjid_sadqa").allowed).toBe(false);
  });

  it("salary from Masjid Umoomi ALLOWED", () => {
    expect(validateMasjidSalaryFund("masjid_umoomi").allowed).toBe(true);
  });

  it("electricity (bijli) from Tameer REJECTED — masjid and madrasa", () => {
    expect(validateMasjidExpense("masjid_tameer", "bijli").allowed).toBe(false);
    expect(validateMasjidExpense("masjid_tameer", "bijli").reason).toContain("بجلی");
  });

  it("construction from Tameer ALLOWED; bijli from Masjid Umoomi ALLOWED", () => {
    expect(validateMasjidExpense("masjid_tameer", "construction").allowed).toBe(true);
    expect(validateMasjidExpense("masjid_umoomi", "bijli").allowed).toBe(true);
    expect(validateMasjidExpense("masjid_umoomi", "pani").allowed).toBe(true);
    expect(validateMasjidExpense("masjid_sadqa", "safai").allowed).toBe(true);
  });

  it("masjid funds never transfer between each other", () => {
    expect(validateMasjidTransfer("masjid_umoomi", "masjid_tameer").allowed).toBe(false);
    expect(validateMasjidTransfer("masjid_umoomi", "masjid_sadqa").allowed).toBe(false);
  });
});

describe("MSJ receipts + WhatsApp share (one-tap, no auto-send)", () => {
  it("serials are MSJ-0001, MSJ-0042, …", () => {
    expect(formatMasjidSerial(1)).toBe("MSJ-0001");
    expect(formatMasjidSerial(42)).toBe("MSJ-0042");
    expect(formatMasjidSerial(1234)).toBe("MSJ-1234");
  });

  it("wa.me link normalises a Pakistani mobile and encodes the message", () => {
    const link = waMeLink("03001234567", "سلام");
    expect(link).not.toBeNull();
    expect(link!.startsWith("https://wa.me/923001234567?text=")).toBe(true);
    expect(link).toContain(encodeURIComponent("سلام"));
    expect(waMeLink(null, "سلام")).toBeNull();
  });

  it("receipt share text names the masjid fund and amount", () => {
    const text = masjidReceiptWhatsAppText({
      madrasaName: "Test Jamia",
      serial: "MSJ-0001",
      donorName: "Ahmed",
      fundNameUr: "مسجد عمومی",
      amountRs: 5000,
      date: "2026-12-20",
    });
    expect(text).toContain("MSJ-0001");
    expect(text).toContain("مسجد عمومی");
    expect(text).toContain("5,000");
  });
});

describe("masjid balance separation (spec §6.4)", () => {
  // Spec example: masjid balance Rs 18,968 must NEVER be in madrasa balances.
  const funds = [
    { id: 1, code: "zakat", kind: "madrasa" as const, openingBalancePaisa: 5_000_000 },
    { id: 2, code: "umoomi", kind: "madrasa" as const, openingBalancePaisa: 1_000_000 },
    { id: 3, code: "masjid_umoomi", kind: "masjid" as const, openingBalancePaisa: 0 },
  ];
  const entries = [
    { fundId: 3, type: "income" as const, amountPaisa: 1_896_800 }, // Rs 18,968 masjid
    { fundId: 1, type: "income" as const, amountPaisa: 500_000 },
  ];

  it("masjid Rs 18,968 is NOT in madrasa totals", () => {
    const balances = computeFundBalances(funds, entries);
    const madrasa = madrasaTotals(balances);
    expect(madrasa.closing).toBe(5_000_000 + 500_000 + 1_000_000);
    expect(madrasa.closing).not.toBe(5_000_000 + 500_000 + 1_000_000 + 1_896_800);
  });

  it("masjid totals hold the Rs 18,968 in their own section", () => {
    const balances = computeFundBalances(funds, entries);
    expect(masjidTotals(balances).closing).toBe(1_896_800);
    expect(balances.find((b) => b.code === "masjid_umoomi")?.closingPaisa).toBe(1_896_800);
  });

  it("pending transfer legs move NO money until approved", () => {
    const withPending = [
      ...entries,
      { fundId: 1, type: "expense" as const, amountPaisa: 250_000, transferGroupId: "pending:abc" },
      { fundId: 2, type: "income" as const, amountPaisa: 250_000, transferGroupId: "pending:abc" },
      // Same legs once approved DO count.
      { fundId: 1, type: "expense" as const, amountPaisa: 100_000, transferGroupId: "def" },
      { fundId: 2, type: "income" as const, amountPaisa: 100_000, transferGroupId: "def" },
    ];
    const balances = computeFundBalances(funds, withPending);
    // Zakat: 5,000,000 + 500,000 − 100,000 (approved only) = 5,400,000.
    expect(balances.find((b) => b.code === "zakat")?.closingPaisa).toBe(5_400_000);
    // Umoomi: 1,000,000 + 100,000 (approved only) = 1,100,000.
    expect(balances.find((b) => b.code === "umoomi")?.closingPaisa).toBe(1_100_000);
  });
});

describe("branch separation (pure filter)", () => {
  it("branch A data is invisible from branch B", () => {
    const rows = [
      { branchId: 1, name: "A receipt" },
      { branchId: 2, name: "B receipt" },
      { branchId: 1, name: "A expense" },
    ];
    expect(filterByBranch(rows, 2)).toEqual([{ branchId: 2, name: "B receipt" }]);
    expect(filterByBranch(rows, 1)).toHaveLength(2);
  });
});

describe("ustad sees timings only (spec §7)", () => {
  it("ustad: no masjid money, timings yes, edit no", () => {
    expect(masjidAccessForRole("ustad")).toEqual({
      canSeeMoney: false,
      canSeeTimings: true,
      canEditTimings: false,
    });
  });

  it("muhtamim / nazim: full masjid access incl. timings edit", () => {
    expect(masjidAccessForRole("muhtamim").canEditTimings).toBe(true);
    expect(masjidAccessForRole("nazim").canEditTimings).toBe(true);
    expect(masjidAccessForRole("muhtamim").canSeeMoney).toBe(true);
  });

  it("accountant: money yes, timings edit no", () => {
    const a = masjidAccessForRole("accountant");
    expect(a.canSeeMoney).toBe(true);
    expect(a.canEditTimings).toBe(false);
  });
});

describe("prayer time format", () => {
  it("accepts HH:MM, rejects the rest", () => {
    expect(isValidPrayerTime("05:15")).toBe(true);
    expect(isValidPrayerTime("13:00")).toBe(true);
    expect(isValidPrayerTime("25:00")).toBe(false);
    expect(isValidPrayerTime("5:15")).toBe(false);
    expect(isValidPrayerTime("")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// pg-mem: branch separation + masjid/madrasa separation at the SQL level
// ---------------------------------------------------------------------------

function buildMemDb() {
  const migrationDir = join(__dirname, "..", "..", "..", "drizzle");
  const files = readdirSync(migrationDir).filter((f) => f.endsWith(".sql"));
  const db = newDb();
  for (const file of files.sort()) {
    const raw = readFileSync(join(migrationDir, file), "utf8");
    const sql = raw.replace(
      /DO \$\$ BEGIN\s+(ALTER TABLE[^;]+;)\s*EXCEPTION[\s\S]*?END \$\$;/g,
      "$1",
    );
    db.public.none(sql);
  }
  return db;
}

describe("masjid + branch separation (pg-mem, real migration)", () => {
  it("branch B sees none of branch A's masjid data; madrasa totals exclude masjid Rs 18,968", () => {
    const db = buildMemDb();

    const a = db.public.one(`insert into branches (name, city) values ('Branch A', 'Multan') returning id`);
    const b = db.public.one(`insert into branches (name, city) values ('Branch B', 'Lahore') returning id`);

    const fund = (branchId: number, kind: string, code: string) =>
      db.public.one(
        `insert into funds (branch_id, kind, code, name_ur, name_en) values (${branchId}, '${kind}', '${code}', '${code}', '${code}') returning id`,
      );
    const zakatA = fund(a.id, "madrasa", "zakat");
    const umoomiA = fund(a.id, "madrasa", "umoomi");
    const masjidA = fund(a.id, "masjid", "masjid_umoomi");
    const masjidB = fund(b.id, "masjid", "masjid_umoomi");

    // Branch A: zakat income Rs 50,000; masjid income Rs 18,968 (spec §6.4 example).
    db.public.none(
      `insert into ledger_entries (branch_id, fund_id, type, amount_paisa) values (${a.id}, ${zakatA.id}, 'income', 5000000)`,
    );
    db.public.none(
      `insert into ledger_entries (branch_id, fund_id, type, amount_paisa) values (${a.id}, ${masjidA.id}, 'income', 1896800)`,
    );
    // Branch B: its own masjid receipt, Rs 1,000.
    const receiptB = db.public.one(
      `insert into receipts (branch_id, fund_id, series, number, serial, amount_paisa) values (${b.id}, ${masjidB.id}, 'MSJ', 1, 'MSJ-0001', 100000) returning id`,
    );
    db.public.none(
      `insert into ledger_entries (branch_id, fund_id, type, amount_paisa, reference_type, reference_id) values (${b.id}, ${masjidB.id}, 'income', 100000, 'receipt', ${receiptB.id})`,
    );

    // Madrasa total for branch A = zakat only (Rs 50,000 + umoomi 0) — masjid 18,968 excluded.
    const madrasaTotal = db.public.one(
      `select coalesce(sum(le.amount_paisa), 0) as total from ledger_entries le
       join funds f on f.id = le.fund_id
       where le.branch_id = ${a.id} and f.kind = 'madrasa'`,
    );
    expect(Number(madrasaTotal.total)).toBe(5_000_000);

    // Masjid total for branch A = Rs 18,968, in its own section.
    const masjidTotal = db.public.one(
      `select coalesce(sum(le.amount_paisa), 0) as total from ledger_entries le
       join funds f on f.id = le.fund_id
       where le.branch_id = ${a.id} and f.kind = 'masjid'`,
    );
    expect(Number(masjidTotal.total)).toBe(1_896_800);

    // Branch B's MSJ receipt is invisible from branch A (branch_id filter).
    const receiptsInA = db.public.many(
      `select * from receipts where branch_id = ${a.id} and series = 'MSJ'`,
    );
    expect(receiptsInA).toHaveLength(0);
    const receiptsInB = db.public.many(
      `select * from receipts where branch_id = ${b.id} and series = 'MSJ'`,
    );
    expect(receiptsInB).toHaveLength(1);
    expect(receiptsInB[0].serial).toBe("MSJ-0001");

    // Namaz timings are per-branch: same date, different rows, no clash.
    db.public.none(
      `insert into namaz_timings (branch_id, date, fajr, isha) values (${a.id}, '2026-12-20', '05:15', '19:30')`,
    );
    db.public.none(
      `insert into namaz_timings (branch_id, date, fajr, isha) values (${b.id}, '2026-12-20', '05:20', '19:35')`,
    );
    const timingsA = db.public.one(`select * from namaz_timings where branch_id = ${a.id}`);
    expect(String(timingsA.fajr)).toMatch(/^05:15/);
  });
});
