import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;

let pool: Pool | null = null;
let dbInstance: Db | null = null;

/**
 * Lazily-created Drizzle client. DATABASE_URL is required at runtime —
 * never hard-code a connection string. In tests, pass a pg-mem pool
 * through `setTestDb` instead (see tests/schema.test.ts).
 */
export function getDb(): Db {
  if (dbInstance) return dbInstance;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.");
  }
  pool = new Pool({ connectionString: url });
  dbInstance = drizzle(pool, { schema });
  return dbInstance;
}

/** Test-only override: use an in-memory pg-mem pool instead of real Postgres. */
export function setTestDb(testDb: Db): void {
  dbInstance = testDb;
}

export { schema };
