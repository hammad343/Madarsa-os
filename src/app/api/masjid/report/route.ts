import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError } from "@/lib/api-error";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { getMasjidReportSection, masjidAccessForRole } from "@/lib/masjid";

/**
 * GET /api/masjid/report — masjid section of the committee report for the
 * active branch (per-fund opening / income / expense / closing, masjid
 * funds only). The reports module embeds this section in its report page.
 */
export async function GET() {
  try {
    const user = await requireUser();
    if (!masjidAccessForRole(user.role).canSeeMoney) {
      return NextResponse.json({ error: "مسجد کے حساب کی آپ کو اجازت نہیں ہے۔" }, { status: 403 });
    }
    const db = getDb();
    const cookieStore = await cookies();
    const branchId = await resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
    const section = await getMasjidReportSection(db, branchId);
    return NextResponse.json(section);
  } catch (e) {
    return apiError(e);
  }
}
