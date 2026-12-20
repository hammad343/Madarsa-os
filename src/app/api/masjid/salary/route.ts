import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { masjidAccessForRole, payMasjidSalary, type FundCode } from "@/lib/masjid";

async function activeBranch(user: Awaited<ReturnType<typeof requireUser>>) {
  const cookieStore = await cookies();
  const db = getDb();
  return resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
}

/**
 * POST /api/masjid/salary — pay a masjid staff salary.
 * Server-side: fund MUST be Masjid Umoomi (zakat / Tameer rejected),
 * net pay computed from base − deductions, balance must cover it.
 */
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
    const now = new Date();
    const result = await payMasjidSalary(db, user, {
      branchId,
      staffId: Number(body.staffId),
      month: Number(body.month) || now.getMonth() + 1,
      year: Number(body.year) || now.getFullYear(),
      fundCode: (body.fundCode as FundCode) ?? "masjid_umoomi",
      attendanceDeductionRs: Number(body.attendanceDeductionRs) || 0,
      advanceDeductionRs: Number(body.advanceDeductionRs) || 0,
      otherDeductionRs: Number(body.otherDeductionRs) || 0,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
