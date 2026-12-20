import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newDb } from "pg-mem";

/**
 * Schema smoke test — no live Postgres needed. Runs the real generated
 * migration SQL against pg-mem, then exercises the core tables the way
 * first-run setup does: branch + settings + Muhtamim user + 8 funds.
 *
 * Uses pg-mem's native query API (not the pg adapter): drizzle's
 * node-postgres driver calls getTypeParser, which pg-mem does not
 * implement. The migration SQL and the table shapes under test are the
 * same ones Drizzle generates and the app uses.
 */
describe("schema (pg-mem, runs the generated migration)", () => {
  it("creates every table from the migration and accepts setup rows", async () => {
    const migrationDir = join(__dirname, "..", "drizzle");
    const files = readdirSync(migrationDir).filter((f) => f.endsWith(".sql"));
    expect(files.length).toBeGreaterThan(0);

    const db = newDb();

    for (const file of files.sort()) {
      const raw = readFileSync(join(migrationDir, file), "utf8");
      // pg-mem does not support drizzle-kit's idempotent `DO $$ BEGIN ...
      // EXCEPTION WHEN duplicate_object` wrappers around FK creation, so
      // unwrap each one to its plain ALTER TABLE statement. The FKs
      // themselves are still created and enforced.
      const sql = raw.replace(
        /DO \$\$ BEGIN\s+(ALTER TABLE[^;]+;)\s*EXCEPTION[\s\S]*?END \$\$;/g,
        "$1",
      );
      db.public.none(sql);
    }

    // First-run setup shape: branch + settings + user + funds.
    // Note: pg-mem has a bug with parameterized ($1) INSERT ... RETURNING,
    // so test literals are inlined (all values below are fixed test data).
    const branch = db.public.one(
      `insert into branches (name, city) values ('Test Jamia', 'Multan') returning id`,
    );
    db.public.none(
      `insert into settings (branch_id, madrasa_name, muhtamim_name, is_setup_complete)
       values (${branch.id}, 'Test Jamia', 'Test Muhtamim', true)`,
    );
    const user = db.public.one(
      `insert into users (branch_id, name, role, pin_hash) values (${branch.id}, 'Test Muhtamim', 'muhtamim', 'hashed') returning id`,
    );

    const fundCodes = [
      ["madrasa", "zakat", true],
      ["madrasa", "sadqa", false],
      ["madrasa", "fitrana", false],
      ["madrasa", "tameerat", false],
      ["madrasa", "umoomi", false],
      ["masjid", "masjid_tameer", false],
      ["masjid", "masjid_umoomi", false],
      ["masjid", "masjid_sadqa", false],
    ] as const;
    for (const [kind, code, isZakat] of fundCodes) {
      db.public.none(
        `insert into funds (branch_id, kind, code, name_ur, name_en, is_zakat)
         values (${branch.id}, '${kind}', '${code}', '${code}', '${code}', ${isZakat})`,
      );
    }

    const funds = db.public.many(`select * from funds`);
    expect(funds).toHaveLength(8);
    expect(funds.find((f) => f.code === "zakat")?.is_zakat).toBe(true);

    // A zakat receipt + its ledger entry.
    const zakatFund = funds.find((f) => f.code === "zakat")!;
    const donor = db.public.one(
      `insert into donors (branch_id, name, phone) values (${branch.id}, 'Test Donor', '03000000000') returning id`,
    );
    const receipt = db.public.one(
      `insert into receipts (branch_id, fund_id, donor_id, series, number, serial, amount_paisa, created_by_id)
       values (${branch.id}, ${zakatFund.id}, ${donor.id}, 'ZKT', 1, 'ZKT-0001', 500000, ${user.id}) returning id`,
    );
    db.public.none(
      `insert into ledger_entries (branch_id, fund_id, type, amount_paisa, reference_type, reference_id, created_by_id)
       values (${branch.id}, ${zakatFund.id}, 'income', 500000, 'receipt', ${receipt.id}, ${user.id})`,
    );
    const entries = db.public.many(`select * from ledger_entries`);
    expect(entries).toHaveLength(1);
    expect(entries[0].amount_paisa).toBe(500000);

    // Duplicate receipt number in the same series must fail (unique index).
    expect(() =>
      db.public.none(
        `insert into receipts (branch_id, fund_id, series, number, serial, amount_paisa)
         values (${branch.id}, ${zakatFund.id}, 'ZKT', 1, 'ZKT-0001', 100)`,
      ),
    ).toThrow();

    // Same number in a different series is fine.
    db.public.none(
      `insert into receipts (branch_id, fund_id, series, number, serial, amount_paisa)
       values (${branch.id}, ${zakatFund.id}, 'MSJ', 1, 'MSJ-0001', 100)`,
    );
  });
});
