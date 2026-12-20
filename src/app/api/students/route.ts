import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { createStudent, listStudents } from "@/lib/students";

/** GET /api/students — list (branch-scoped; Ustad: assigned only, masked). Query: ?classId=&search=&status= */
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const url = new URL(req.url);
    const classId = url.searchParams.get("classId");
    const search = url.searchParams.get("search") ?? undefined;
    const status = url.searchParams.get("status") as "active" | "left" | "graduated" | null;
    const students = await listStudents(user, {
      classId: classId ? Number(classId) : undefined,
      search,
      status: status ?? undefined,
    });
    return NextResponse.json({ students });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/students — create (Muhtamim / Nazim / Accountant). */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "ڈیٹا درست نہیں۔" }, { status: 400 });
    const student = await createStudent(user, body);
    return NextResponse.json({ student }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
