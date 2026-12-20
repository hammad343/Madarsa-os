/**
 * GET /api/hostel?month=&year= — rooms, assignments, mess summary for the month.
 * POST /api/hostel — add a hostel room.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError, monthYearFromSearchParams, parseJsonBody } from "@/lib/api-error";
import { addRoom, listAssignments, listRooms, messSummaryForMonth } from "@/lib/hostel";

const addRoomSchema = z.object({
  roomNo: z.string().min(1, "کمرے کا نمبر ضروری ہے۔").max(50),
  capacity: z.number().int().min(0, "گنجائش منفی نہیں ہو سکتی۔"),
});

export async function GET(req: Request) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const { month, year } = monthYearFromSearchParams(new URL(req.url).searchParams);
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const [rooms, assignments, mess] = await Promise.all([
      listRooms(db, branchId),
      listAssignments(db, branchId),
      messSummaryForMonth(db, branchId, month, year),
    ]);
    return NextResponse.json({ rooms, assignments, mess, month, year });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const body = await parseJsonBody(req);
    const parsed = addRoomSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "غلط ڈیٹا۔" }, { status: 400 });
    }
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const { id } = await addRoom(db, branchId, parsed.data);
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return apiError(e);
  }
}
