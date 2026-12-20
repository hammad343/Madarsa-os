import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError } from "@/lib/api-error";
import { getConsolidatedCommitteeReport } from "@/lib/branches";

/**
 * GET /api/branches/report — consolidated committee report: every branch,
 * each with its madrasa section and its masjid section (totals kept
 * separate). The reports module owns the report page; this is the data
 * it renders. Ustad has no access to reports.
 */
export async function GET() {
  try {
    const user = await requireUser();
    if (user.role === "ustad") {
      return NextResponse.json({ error: "رپورٹ کی آپ کو اجازت نہیں ہے۔" }, { status: 403 });
    }
    const db = getDb();
    const report = await getConsolidatedCommitteeReport(db);
    return NextResponse.json(report);
  } catch (e) {
    return apiError(e);
  }
}
