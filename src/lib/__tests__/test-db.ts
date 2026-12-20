/**
 * test-db.ts — pg-mem test harness for module C (and any later module
 * that needs the real Drizzle queries against an in-memory Postgres).
 *
 * The REAL migration (drizzle/0000_*.sql) runs, minus the `DO $$ ... ADD
 * CONSTRAINT` blocks pg-mem cannot parse (FK enforcement is not needed
 * for these tests — the service layer checks branch/class ownership).
 *
 * Why the pool wrapper: drizzle's node-postgres driver sends a
 * `types: { getTypeParser }` query config and `rowMode: "array"`, both
 * rejected by pg-mem's pg adapter. The wrapper re-implements
 * pool/client `.query` on `mem.public.query` (which returns rows +
 * ordered fields), inlines $1..$n params as literals first (pg-mem also
 * chokes on `default` in a VALUES list next to bound parameters), and
 * rebuilds array-mode rows from the field order — exactly what
 * drizzle's row mapper expects. BEGIN/COMMIT pass through pg-mem, so
 * `db.transaction` works.
 */
import { readFileSync } from "node:fs";
import { newDb, type IMemoryDb } from "pg-mem";
import { drizzle } from "drizzle-orm/node-postgres";
import { setTestDb, type Db } from "@/db";
import { branches, classes, users } from "@/db/schema";
import type { CurrentUser } from "@/lib/auth";

export interface TestDb {
  db: Db;
  mem: IMemoryDb;
  pool: { end: () => Promise<void> };
}

export function makeTestDb(): TestDb {
  const mem = newDb();
  const sql = readFileSync("drizzle/0000_nappy_the_santerians.sql", "utf8");
  for (const stmt of sql.split("--> statement-breakpoint")) {
    const s = stmt.trim();
    if (s && !s.startsWith("DO $$")) mem.public.none(s);
  }
  const pg = mem.adapters.createPg();
  const pool = new pg.Pool();

  // Replace $n placeholders with literals, LARGEST index first: a naive
  // ascending pass would corrupt $10/$11 (the "$1" in "$10" gets
  // replaced first). Descending is safe because $10+ are gone before $1
  // is touched.
  const inlineParams = (text: string, params: unknown[]): string => {
    let out = text;
    for (let i = params.length - 1; i >= 0; i--) {
      const p = params[i];
      const lit =
        p === null || p === undefined
          ? "NULL"
          : typeof p === "number"
            ? String(p)
            : typeof p === "boolean"
              ? p
                ? "true"
                : "false"
              : p instanceof Date
                ? `'${p.toISOString()}'`
                : `'${String(p).replace(/'/g, "''")}'`;
      out = out.split(`$${i + 1}`).join(lit);
    }
    return out;
  };

  const runQuery = async (q: unknown, values: unknown) => {
    const queryObj = q as { text?: string; values?: unknown[]; rowMode?: string } | string;
    const text = typeof queryObj === "string" ? queryObj : (queryObj.text ?? "");
    const params: unknown[] = Array.isArray(values)
      ? values
      : (typeof queryObj === "object" && queryObj.values ? queryObj.values : []);
    const res = mem.public.query(inlineParams(text, params)) as {
      rows: Record<string, unknown>[];
      fields: { name: string }[];
      rowCount?: number;
      command?: string;
    };
    const rows =
      typeof queryObj === "object" && queryObj.rowMode === "array"
        ? res.rows.map((r) => res.fields.map((f) => r[f.name]))
        : res.rows;
    return { rows, rowCount: res.rowCount ?? rows.length, command: res.command ?? "", fields: [] };
  };

  const wrapQuery = (target: { query: (...args: unknown[]) => unknown }) => {
    target.query = (q: unknown, values?: unknown, cb?: unknown) => {
      const p = runQuery(q, values);
      if (typeof cb === "function") {
        (p as Promise<unknown>).then((r) => (cb as (e: null, r: unknown) => void)(null, r)).catch((e) => (cb as (e: unknown) => void)(e));
        return undefined;
      }
      if (typeof values === "function") {
        (p as Promise<unknown>)
          .then((r) => (values as (e: null, r: unknown) => void)(null, r))
          .catch((e) => (values as (e: unknown) => void)(e));
        return undefined;
      }
      return p;
    };
  };

  wrapQuery(pool as unknown as { query: (...args: unknown[]) => unknown });
  const origConnect = pool.connect.bind(pool);
  (pool as unknown as { connect: (...args: unknown[]) => Promise<unknown> }).connect = async (
    ...args: unknown[]
  ) => {
    const client = (await (origConnect as (...a: unknown[]) => Promise<unknown>)(...args)) as {
      query: (...args: unknown[]) => unknown;
    };
    wrapQuery(client);
    return client;
  };

  const db = drizzle(pool as never) as Db;
  // Service functions default to getDb() — point it at the test DB.
  setTestDb(db);
  return { db, mem, pool: pool as unknown as { end: () => Promise<void> } };
}

export interface SeedBase {
  branchId: number;
  muhtamim: CurrentUser;
  nazim: CurrentUser;
  ustad: CurrentUser;
  accountant: CurrentUser;
  classHifzId: number;
  classDarjaId: number;
}

/**
 * One branch, one user per role, two classes: "Hifz" assigned to the
 * Ustad and "Darja-e-Ula" assigned to nobody (the Ustad must NOT see
 * its students). Returns the CurrentUser objects the services take.
 */
export async function seedBase(db: Db): Promise<SeedBase> {
  const [branch] = await db.insert(branches).values({ name: "Jamia Test", city: "Multan" }).returning({ id: branches.id });
  const branchId = branch.id;
  const mkUser = async (name: string, role: CurrentUser["role"]): Promise<CurrentUser> => {
    const [u] = await db
      .insert(users)
      .values({ branchId, name, role, pinHash: "test-hash" })
      .returning({ id: users.id });
    return { id: u.id, branchId, name, role };
  };
  const muhtamim = await mkUser("Muhtamim Test", "muhtamim");
  const nazim = await mkUser("Nazim Test", "nazim");
  const ustad = await mkUser("Ustad Test", "ustad");
  const accountant = await mkUser("Accountant Test", "accountant");
  const [classHifz] = await db
    .insert(classes)
    .values({ branchId, name: "Hifz", ustadId: ustad.id })
    .returning({ id: classes.id });
  const [classDarja] = await db
    .insert(classes)
    .values({ branchId, name: "Darja-e-Ula" })
    .returning({ id: classes.id });
  return { branchId, muhtamim, nazim, ustad, accountant, classHifzId: classHifz.id, classDarjaId: classDarja.id };
}
