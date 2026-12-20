/**
 * GET /api/reports?type=monthly|attendance|consolidated&month=&year=
 * Monthly fund report (per fund, masjid kept in its own section),
 * monthly attendance summary, or the consolidated multi-branch report.
 * Consolidated aggregates every branch for Muhtamim/Nazim; Accountant
 * sees only their own branch (branch separation, spec §2.18).
 * Ustad gets empty data (spec §7).
 */
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError, monthYearFromSearchParams } from "@/lib/api-error";
import {
  getAttendanceSummary,
  getConsolidatedReport,
  getMonthlyFundReport,
  listAllBranches,
} from "@/lib/reports";

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    if (user.role === "ustad") {
      return NextResponse.json({ type: "empty", message: "آپ کو اس حصے کی اجازت نہیں ہے۔" });
    }
    const searchParams = new URL(req.url).searchParams;
    const type = searchParams.get("type") ?? "monthly";
    const { month, year } = monthYearFromSearchParams(searchParams);
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);

    if (type === "attendance") {
      const summary = await getAttendanceSummary(db, branchId, month, year);
      return NextResponse.json({ type, summary, month, year });
    }
    if (type === "consolidated") {
      const branchIds =
        user.role === "accountant"
          ? [branchId]
          : (await listAllBranches(db)).map((b) => b.id);
      const report = await getConsolidatedReport(db, branchIds, month, year);
      return NextResponse.json({ type, report, month, year });
    }
    const funds = await getMonthlyFundReport(db, branchId, month, year);
    return NextResponse.json({ type: "monthly", funds, month, year });
  } catch (e) {
    return apiError(e);
  }
}
