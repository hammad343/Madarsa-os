/**
 * GET /api/hostel/students — active students for the assignment picker
 * (id, name, mustahiq). Ustad gets an empty list.
 */
import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { students } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError } from "@/lib/api-error";

export async function GET() {
  try {
    const user = await requireUser();
    if (user.role === "ustad") return NextResponse.json({ students: [] });
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const rows = await db
      .select({ id: students.id, name: students.name, isMustahiq: students.isMustahiq })
      .from(students)
      .where(and(eq(students.branchId, branchId), eq(students.status, "active")))
      .orderBy(asc(students.name));
    return NextResponse.json({ students: rows });
  } catch (e) {
    return apiError(e);
  }
}
