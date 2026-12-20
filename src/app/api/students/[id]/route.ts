import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { getStudent, getStudentDetail, updateStudent } from "@/lib/students";

/** GET /api/students/[id] — student card: Hifz progress + attendance % + fee status. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const detail = await getStudentDetail(user, Number(id));
    return NextResponse.json({ student: detail });
  } catch (e) {
    return apiError(e);
  }
}

/** PATCH /api/students/[id] — edit (Muhtamim / Nazim / Accountant). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "ڈیٹا درست نہیں۔" }, { status: 400 });
    const student = await updateStudent(user, Number(id), body);
    return NextResponse.json({ student });
  } catch (e) {
    return apiError(e);
  }
}
