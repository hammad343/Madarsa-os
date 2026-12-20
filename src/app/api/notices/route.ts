import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { createNotice, listNotices, type NoticeAudience } from "@/lib/notices";

async function activeBranch(user: Awaited<ReturnType<typeof requireUser>>) {
  const cookieStore = await cookies();
  const db = getDb();
  return resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
}

/** GET /api/notices — active notices for the active branch (every role). */
export async function GET() {
  try {
    const user = await requireUser();
    const db = getDb();
    const branchId = await activeBranch(user);
    const rows = await listNotices(db, branchId, user.role === "muhtamim" || user.role === "nazim");
    return NextResponse.json({ branchId, notices: rows });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/notices — post a notice (Muhtamim / Nazim only). */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const db = getDb();
    const branchId = await activeBranch(user);
    const result = await createNotice(db, user, {
      branchId,
      title: typeof body.title === "string" ? body.title : "",
      body: typeof body.body === "string" ? body.body : "",
      audience: (body.audience as NoticeAudience) ?? "all",
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
