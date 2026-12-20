import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError } from "@/lib/api-error";
import { listClasses } from "@/lib/students";

/** GET /api/students/classes — classes for the student form (Ustad: assigned only). */
export async function GET() {
  try {
    const user = await requireUser();
    const classes = await listClasses(user);
    return NextResponse.json({ classes });
  } catch (e) {
    return apiError(e);
  }
}
