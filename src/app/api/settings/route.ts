import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import {
  BRANCH_COOKIE,
  getBranchSettings,
  listBranchFunds,
  parseBranchCookie,
  renameMadrasa,
  resolveActiveBranchId,
} from "@/lib/branches";

/** GET /api/settings — settings + funds of the active branch (Muhtamim / Nazim only). */
export async function GET() {
  try {
    const user = await requireUser();
    if (user.role !== "muhtamim" && user.role !== "nazim") {
      return NextResponse.json({ error: "ترتیبات کی آپ کو اجازت نہیں ہے۔" }, { status: 403 });
    }
    const db = getDb();
    const cookieStore = await cookies();
    const branchId = await resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
    const [settingsRow, fundsList] = await Promise.all([
      getBranchSettings(db, branchId),
      listBranchFunds(db, branchId),
    ]);
    return NextResponse.json({ branchId, settings: settingsRow, funds: fundsList });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/settings — rename the madrasa (Muhtamim only). */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body || typeof body.madrasaName !== "string") {
      return NextResponse.json({ error: "مدرسہ کا نام درج کریں۔" }, { status: 400 });
    }
    const db = getDb();
    const cookieStore = await cookies();
    const branchId = await resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
    await renameMadrasa(db, user, branchId, body.madrasaName);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
