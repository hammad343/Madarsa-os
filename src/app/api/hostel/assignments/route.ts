/**
 * POST /api/hostel/assignments — assign a student to a room (with an
 * optional monthly boarding charge, billed under the hostel fee head),
 * or end an assignment: { action: "end", assignmentId, endDate }.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { assignStudent, endAssignment } from "@/lib/hostel";
import { rsToPaisa } from "@/lib/format";

const assignSchema = z.object({
  action: z.literal("assign").optional(),
  studentId: z.number().int().positive(),
  roomId: z.number().int().positive(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ درست نہیں۔"),
  boardingChargeRs: z.number().int().min(0).optional(),
});

const endSchema = z.object({
  action: z.literal("end"),
  assignmentId: z.number().int().positive(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ درست نہیں۔"),
});

export async function POST(req: Request) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const body = await parseJsonBody(req);
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const ended = endSchema.safeParse(body);
    if (ended.success) {
      await endAssignment(db, branchId, ended.data.assignmentId, ended.data.endDate);
      return NextResponse.json({ ok: true });
    }
    const assigned = assignSchema.safeParse(body);
    if (assigned.success) {
      const result = await assignStudent(db, branchId, {
        studentId: assigned.data.studentId,
        roomId: assigned.data.roomId,
        startDate: assigned.data.startDate,
        boardingChargePaisa:
          assigned.data.boardingChargeRs !== undefined ? rsToPaisa(assigned.data.boardingChargeRs) : undefined,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    return NextResponse.json({ error: "غلط درخواست۔" }, { status: 400 });
  } catch (e) {
    return apiError(e);
  }
}
