import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import {
  addMasjidStaff,
  getTodayMasjidAttendance,
  listMasjidStaff,
  masjidAccessForRole,
  type MasjidStaffRole,
} from "@/lib/masjid";

async function activeBranch(user: Awaited<ReturnType<typeof requireUser>>) {
  const cookieStore = await cookies();
  const db = getDb();
  return resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
}

function deny() {
  return NextResponse.json({ error: "مسجد کے حساب کی آپ کو اجازت نہیں ہے۔" }, { status: 403 });
}

/** GET /api/masjid/staff — masjid staff + today's attendance. */
export async function GET() {
  try {
    const user = await requireUser();
    if (!masjidAccessForRole(user.role).canSeeMoney) return deny();
    const db = getDb();
    const branchId = await activeBranch(user);
    const [staffList, attendance] = await Promise.all([
      listMasjidStaff(db, branchId),
      getTodayMasjidAttendance(db, branchId),
    ]);
    return NextResponse.json({ branchId, staff: staffList, attendanceToday: attendance });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/masjid/staff — add Imam / Muazzin / Khadim. */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    if (!masjidAccessForRole(user.role).canSeeMoney) return deny();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const db = getDb();
    const branchId = await activeBranch(user);
    const result = await addMasjidStaff(db, user, {
      branchId,
      name: typeof body.name === "string" ? body.name : "",
      role: body.role as MasjidStaffRole,
      salaryRs: Number(body.salaryRs),
      phone: typeof body.phone === "string" ? body.phone : undefined,
      joiningDate: typeof body.joiningDate === "string" ? body.joiningDate : undefined,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
