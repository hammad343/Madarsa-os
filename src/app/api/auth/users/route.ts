import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";

/**
 * GET /api/auth/users — active users for the login picker.
 * Names + roles ONLY. PIN hashes never leave the server.
 */
export async function GET() {
  const db = getDb();
  const rows = await db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(eq(users.isActive, true));
  return NextResponse.json({ users: rows });
}
