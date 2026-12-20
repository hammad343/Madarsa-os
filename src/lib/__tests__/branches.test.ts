import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newDb } from "pg-mem";
import {
  aggregateBranchReport,
  parseBranchCookie,
  pickActiveBranch,
  validateBranchInput,
  validateNewUser,
  validateOpeningBalanceChange,
} from "../branches";

/**
 * Branches + settings tests (module E). Pure helpers first; pg-mem runs
 * the real migration with raw SQL (same pattern as tests/schema.test.ts).
 *
 * Spec refs: §2.18 (branch switcher, per-branch separation), §6.6
 * (branch separation + consolidated report), §3.22 (settings).
 */

describe("pickActiveBranch", () => {
  const known = [1, 2];
  it("cookie branch wins when it exists and the role may switch", () => {
    expect(pickActiveBranch({ userBranchId: 1, userRole: "muhtamim", cookieBranchId: 2, knownBranchIds: known })).toBe(2);
    expect(pickActiveBranch({ userBranchId: 1, userRole: "accountant", cookieBranchId: 2, knownBranchIds: known })).toBe(2);
  });

  it("falls back to the user's branch when the cookie branch does not exist", () => {
    expect(pickActiveBranch({ userBranchId: 1, userRole: "muhtamim", cookieBranchId: 99, knownBranchIds: known })).toBe(1);
    expect(pickActiveBranch({ userBranchId: 1, userRole: "muhtamim", cookieBranchId: null, knownBranchIds: known })).toBe(1);
  });

  it("ustad never switches — always his own branch", () => {
    expect(pickActiveBranch({ userBranchId: 1, userRole: "ustad", cookieBranchId: 2, knownBranchIds: known })).toBe(1);
  });
});

describe("parseBranchCookie", () => {
  it("parses a numeric id, rejects the rest", () => {
    expect(parseBranchCookie("2")).toBe(2);
    expect(parseBranchCookie(undefined)).toBe(null);
    expect(parseBranchCookie("abc")).toBe(null);
    expect(parseBranchCookie("0")).toBe(null);
    expect(parseBranchCookie("-1")).toBe(null);
  });
});

describe("validateBranchInput", () => {
  it("requires a name", () => {
    expect(validateBranchInput({ name: "" }).ok).toBe(false);
    expect(validateBranchInput({ name: "  " }).ok).toBe(false);
    expect(validateBranchInput({ name: "Jamia Qasim-ul-Uloom, Multan", city: "Multan" }).ok).toBe(true);
  });
});

describe("validateOpeningBalanceChange", () => {
  it("requires a non-negative amount AND an audit note", () => {
    expect(validateOpeningBalanceChange({ newOpeningRs: -5, note: "register" }).ok).toBe(false);
    expect(validateOpeningBalanceChange({ newOpeningRs: 1000, note: "" }).ok).toBe(false);
    expect(validateOpeningBalanceChange({ newOpeningRs: 0, note: "register se" }).ok).toBe(true);
    expect(validateOpeningBalanceChange({ newOpeningRs: 50000, note: "register se" }).ok).toBe(true);
  });
});

describe("validateNewUser (role / PIN management)", () => {
  it("PIN must be 4–6 digits", () => {
    expect(validateNewUser({ name: "Ali", role: "nazim", pin: "123" }).ok).toBe(false);
    expect(validateNewUser({ name: "Ali", role: "nazim", pin: "1234567" }).ok).toBe(false);
    expect(validateNewUser({ name: "Ali", role: "nazim", pin: "1234" }).ok).toBe(true);
    expect(validateNewUser({ name: "Ali", role: "nazim", pin: "123456" }).ok).toBe(true);
    expect(validateNewUser({ name: "Ali", role: "nazim", pin: "abcd" }).ok).toBe(false);
  });

  it("role must be a real role and a name is required", () => {
    expect(validateNewUser({ name: "", role: "nazim", pin: "1234" }).ok).toBe(false);
    expect(validateNewUser({ name: "Ali", role: "admin", pin: "1234" }).ok).toBe(false);
  });
});

describe("aggregateBranchReport (consolidated report shape)", () => {
  it("keeps madrasa and masjid sections separate per branch", () => {
    const funds = [
      { id: 1, code: "zakat", kind: "madrasa" as const, openingBalancePaisa: 5_000_000 },
      { id: 2, code: "masjid_umoomi", kind: "masjid" as const, openingBalancePaisa: 0 },
    ];
    const entries = [
      { fundId: 1, type: "income" as const, amountPaisa: 200_000 },
      { fundId: 2, type: "income" as const, amountPaisa: 1_896_800 },
    ];
    const report = aggregateBranchReport(1, funds, entries);
    expect(report.branchId).toBe(1);
    expect(report.madrasa).toHaveLength(1);
    expect(report.madrasa[0].closingPaisa).toBe(5_200_000);
    expect(report.masjid).toHaveLength(1);
    expect(report.masjid[0].closingPaisa).toBe(1_896_800);
  });

  it("pending transfer legs move NO money in the consolidated report", () => {
    const funds = [
      { id: 1, code: "sadqa", kind: "madrasa" as const, openingBalancePaisa: 1_000_000 },
      { id: 2, code: "umoomi", kind: "madrasa" as const, openingBalancePaisa: 2_000_000 },
    ];
    const entries = [
      { fundId: 1, type: "expense" as const, amountPaisa: 250_000, transferGroupId: "pending:x" },
      { fundId: 2, type: "income" as const, amountPaisa: 250_000, transferGroupId: "pending:x" },
    ];
    const report = aggregateBranchReport(1, funds, entries);
    expect(report.madrasa.find((f) => f.code === "sadqa")?.closingPaisa).toBe(1_000_000);
    expect(report.madrasa.find((f) => f.code === "umoomi")?.closingPaisa).toBe(2_000_000);
  });
});

// ---------------------------------------------------------------------------
// pg-mem: per-branch funds + consolidated sums at the SQL level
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

describe("branch separation + consolidated report (pg-mem, real migration)", () => {
  it("each branch has its own 8 funds; consolidated sums keep madrasa and masjid apart", () => {
    const db = buildMemDb();

    const a = db.public.one(`insert into branches (name, city) values ('Jamia Qasim-ul-Uloom, Multan', 'Multan') returning id`);
    const b = db.public.one(`insert into branches (name, city) values ('Test Branch 2', 'Lahore') returning id`);

    const fundCodes = [
      ["madrasa", "zakat"],
      ["madrasa", "sadqa"],
      ["madrasa", "fitrana"],
      ["madrasa", "tameerat"],
      ["madrasa", "umoomi"],
      ["masjid", "masjid_tameer"],
      ["masjid", "masjid_umoomi"],
      ["masjid", "masjid_sadqa"],
    ] as const;
    const ids: Record<string, Record<string, number>> = { [a.id]: {}, [b.id]: {} };
    for (const branch of [a, b]) {
      for (const [kind, code] of fundCodes) {
        const row = db.public.one(
          `insert into funds (branch_id, kind, code, name_ur, name_en) values (${branch.id}, '${kind}', '${code}', '${code}', '${code}') returning id`,
        );
        ids[branch.id][code] = row.id;
      }
    }

    // Branch A: zakat Rs 50,000 in, masjid Rs 18,968 in. Branch B: nothing.
    db.public.none(
      `insert into ledger_entries (branch_id, fund_id, type, amount_paisa) values (${a.id}, ${ids[a.id].zakat}, 'income', 5000000)`,
    );
    db.public.none(
      `insert into ledger_entries (branch_id, fund_id, type, amount_paisa) values (${a.id}, ${ids[a.id].masjid_umoomi}, 'income', 1896800)`,
    );

    // Per-branch fund counts: 8 each, and the unique (branch, code) index holds.
    const countA = db.public.one(`select count(*) as c from funds where branch_id = ${a.id}`);
    const countB = db.public.one(`select count(*) as c from funds where branch_id = ${b.id}`);
    expect(Number(countA.c)).toBe(8);
    expect(Number(countB.c)).toBe(8);
    expect(() =>
      db.public.none(
        `insert into funds (branch_id, kind, code, name_ur, name_en) values (${a.id}, 'madrasa', 'zakat', 'x', 'x')`,
      ),
    ).toThrow();

    // Consolidated report query: per branch, madrasa closing vs masjid closing.
    const rows = db.public.many(
      `select f.branch_id, f.kind, coalesce(sum(le.amount_paisa), 0) as total
       from funds f left join ledger_entries le on le.fund_id = f.id
       group by f.branch_id, f.kind order by f.branch_id, f.kind`,
    );
    const at = (branchId: number, kind: string) =>
      Number(rows.find((r) => Number(r.branch_id) === branchId && r.kind === kind)?.total ?? 0);
    expect(at(a.id, "madrasa")).toBe(5_000_000);
    expect(at(a.id, "masjid")).toBe(1_896_800);
    expect(at(b.id, "madrasa")).toBe(0);
    expect(at(b.id, "masjid")).toBe(0);

    // Notices are per-branch too.
    db.public.none(
      `insert into notices (branch_id, title, body, audience) values (${a.id}, 'Test', 'Body', 'all')`,
    );
    expect(db.public.many(`select * from notices where branch_id = ${b.id}`)).toHaveLength(0);
    expect(db.public.many(`select * from notices where branch_id = ${a.id}`)).toHaveLength(1);
  });
});
