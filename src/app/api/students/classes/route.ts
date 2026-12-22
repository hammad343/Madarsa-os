import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { createClass, listClasses } from "@/lib/students";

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

/**
 * POST /api/students/classes — create a class (darja/shoba).
 * PROD-DEPLOY FIX (not in the GitHub rebuild yet — merge back): without
 * this, attendance and Hifz could never be used — no class could exist.
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "ڈیٹا درست نہیں۔" }, { status: 400 });
    const created = await createClass(user, body);
    return NextResponse.json({ ok: true, ...created }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
