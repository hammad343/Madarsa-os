import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { markMasjidStaffAttendance, masjidAccessForRole } from "@/lib/masjid";

async function activeBranch(user: Awaited<ReturnType<typeof requireUser>>) {
  const cookieStore = await cookies();
  const db = getDb();
  return resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
}

/** POST /api/masjid/staff/attendance — mark one day for a masjid staff member. */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    if (!masjidAccessForRole(user.role).canSeeMoney) {
      return NextResponse.json({ error: "مسجد کے حساب کی آپ کو اجازت نہیں ہے۔" }, { status: 403 });
    }
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const db = getDb();
    const branchId = await activeBranch(user);
    const result = await markMasjidStaffAttendance(db, user, {
      branchId,
      staffId: Number(body.staffId),
      date: typeof body.date === "string" ? body.date : undefined,
      status: body.status as "present" | "absent" | "leave" | "half_day",
      note: typeof body.note === "string" ? body.note : undefined,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
