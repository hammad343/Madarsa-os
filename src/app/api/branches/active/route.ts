import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { BRANCH_COOKIE, listBranches } from "@/lib/branches";

/**
 * POST /api/branches/active — switch the active branch. Stored in a
 * cookie; the server resolves it on every request (and Ustad can never
 * switch away from his own branch — see pickActiveBranch).
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    const branchId = Number(body?.branchId);
    if (!Number.isInteger(branchId) || branchId <= 0) {
      return NextResponse.json({ error: "شاخ درست چنیں۔" }, { status: 400 });
    }
    const db = getDb();
    const all = await listBranches(db);
    if (!all.some((b) => b.id === branchId)) {
      return NextResponse.json({ error: "شاخ نہیں ملی۔" }, { status: 404 });
    }
    if (user.role === "ustad" && branchId !== user.branchId) {
      return NextResponse.json({ error: "استاد اپنی شاخ نہیں بدل سکتا۔" }, { status: 403 });
    }
    const cookieStore = await cookies();
    cookieStore.set(BRANCH_COOKIE, String(branchId), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    });
    return NextResponse.json({ ok: true, activeBranchId: branchId });
  } catch (e) {
    return apiError(e);
  }
}
