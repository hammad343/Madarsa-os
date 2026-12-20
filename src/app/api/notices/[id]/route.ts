import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { setNoticeActive } from "@/lib/notices";

/** PATCH /api/notices/[id] — hide / restore a notice (Muhtamim / Nazim only). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const { id } = await params;
    const noticeId = Number(id);
    if (!Number.isInteger(noticeId) || noticeId <= 0) {
      return NextResponse.json({ error: "نوٹس نہیں ملا۔" }, { status: 404 });
    }
    const db = getDb();
    const cookieStore = await cookies();
    const branchId = await resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
    await setNoticeActive(db, user, branchId, noticeId, body.isActive === true);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
