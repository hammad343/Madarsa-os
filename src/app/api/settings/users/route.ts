import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import {
  BRANCH_COOKIE,
  createBranchUser,
  listBranchUsers,
  parseBranchCookie,
  resolveActiveBranchId,
  setBranchUserActive,
} from "@/lib/branches";
import type { Role } from "@/lib/masjid";

async function activeBranch(user: Awaited<ReturnType<typeof requireUser>>) {
  const cookieStore = await cookies();
  const db = getDb();
  return resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
}

function deny() {
  return NextResponse.json({ error: "صارفین کا انتظام صرف مہتمم یا ناظم کر سکتا ہے۔" }, { status: 403 });
}

/** GET /api/settings/users — users of the active branch (Muhtamim / Nazim only). */
export async function GET() {
  try {
    const user = await requireUser();
    if (user.role !== "muhtamim" && user.role !== "nazim") return deny();
    const db = getDb();
    const branchId = await activeBranch(user);
    const usersList = await listBranchUsers(db, branchId);
    return NextResponse.json({ branchId, users: usersList });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/settings/users — create a user with a PIN (Muhtamim / Nazim only). */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    if (user.role !== "muhtamim" && user.role !== "nazim") return deny();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const db = getDb();
    const branchId = await activeBranch(user);
    const result = await createBranchUser(db, user, {
      branchId,
      name: typeof body.name === "string" ? body.name : "",
      role: body.role as Role,
      pin: typeof body.pin === "string" ? body.pin : "",
      phone: typeof body.phone === "string" ? body.phone : undefined,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}

/** PATCH /api/settings/users — activate / deactivate a user (Muhtamim / Nazim only). */
export async function PATCH(req: Request) {
  try {
    const user = await requireUser();
    if (user.role !== "muhtamim" && user.role !== "nazim") return deny();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const db = getDb();
    await setBranchUserActive(db, user, Number(body.id), body.isActive === true);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
