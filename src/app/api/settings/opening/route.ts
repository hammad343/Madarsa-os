import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId, updateOpeningBalance } from "@/lib/branches";

/**
 * POST /api/settings/opening — edit a fund's opening balance (Muhtamim
 * only). Requires an audit note; the change is recorded as a zero-amount
 * ledger entry so it stays visible in the audit trail.
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const db = getDb();
    const cookieStore = await cookies();
    const branchId = await resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
    await updateOpeningBalance(db, user, {
      branchId,
      fundId: Number(body.fundId),
      newOpeningRs: Number(body.newOpeningRs),
      note: typeof body.note === "string" ? body.note : "",
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
