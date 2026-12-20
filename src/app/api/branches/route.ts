import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import {
  BRANCH_COOKIE,
  createBranch,
  listBranches,
  parseBranchCookie,
  resolveActiveBranchId,
} from "@/lib/branches";

/** GET /api/branches — all branches + the active one. */
export async function GET() {
  try {
    const user = await requireUser();
    const db = getDb();
    const cookieStore = await cookies();
    const [all, activeId] = await Promise.all([
      listBranches(db),
      resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value)),
    ]);
    return NextResponse.json({ branches: all, activeBranchId: activeId });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/branches — create a branch (Muhtamim only). */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const db = getDb();
    const result = await createBranch(db, user, {
      name: typeof body.name === "string" ? body.name : "",
      city: typeof body.city === "string" ? body.city : undefined,
      address: typeof body.address === "string" ? body.address : undefined,
      phone: typeof body.phone === "string" ? body.phone : undefined,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
