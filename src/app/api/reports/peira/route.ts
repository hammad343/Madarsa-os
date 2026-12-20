/**
 * GET /api/reports/peira?format=text|csv — PEIRA export download
 * (profile + funds summary + student list). Export-only, no import.
 * Ustad is rejected (no PEIRA access, spec §7).
 */
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError } from "@/lib/api-error";
import { buildPeiraCsv, buildPeiraText, getPeiraData } from "@/lib/reports";

export async function GET(req: Request) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const format = new URL(req.url).searchParams.get("format") ?? "text";
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const data = await getPeiraData(db, branchId);
    const stamp = data.reportDate.replaceAll("-", "");
    if (format === "csv") {
      const csv = buildPeiraCsv(data);
      return new NextResponse(`\uFEFF${csv}`, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="peira-${stamp}.csv"`,
        },
      });
    }
    const text = buildPeiraText(data);
    return new NextResponse(text, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="peira-${stamp}.txt"`,
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
