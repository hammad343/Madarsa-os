/**
 * POST /api/payroll/attendance — mark one day of staff attendance
 * (present / absent / leave / half_day). Drives the payroll deduction.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { getStaffById, markStaffAttendance } from "@/lib/payroll";

const schema = z.object({
  staffId: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ درست نہیں۔"),
  status: z.enum(["present", "absent", "leave", "half_day"]),
});

export async function POST(req: Request) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const body = await parseJsonBody(req);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "غلط ڈیٹا۔" }, { status: 400 });
    }
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const member = await getStaffById(db, branchId, parsed.data.staffId);
    if (!member) return NextResponse.json({ error: "عملہ نہیں ملا۔" }, { status: 404 });
    await markStaffAttendance(db, branchId, {
      staffId: parsed.data.staffId,
      date: parsed.data.date,
      status: parsed.data.status,
      markedById: user.id,
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
