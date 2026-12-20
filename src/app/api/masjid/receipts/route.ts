import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import {
  createMasjidReceipt,
  getFundBalances,
  getRecentMasjidReceipts,
  masjidAccessForRole,
  type FundCode,
} from "@/lib/masjid";

async function activeBranch(user: Awaited<ReturnType<typeof requireUser>>) {
  const cookieStore = await cookies();
  const db = getDb();
  return resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
}

/** GET /api/masjid/receipts — recent MSJ receipts + masjid funds (money roles only). */
export async function GET() {
  try {
    const user = await requireUser();
    if (!masjidAccessForRole(user.role).canSeeMoney) {
      return NextResponse.json({ error: "مسجد کے حساب کی آپ کو اجازت نہیں ہے۔" }, { status: 403 });
    }
    const db = getDb();
    const branchId = await activeBranch(user);
    const [receipts, balances] = await Promise.all([
      getRecentMasjidReceipts(db, branchId, 20),
      getFundBalances(db, branchId, "masjid"),
    ]);
    return NextResponse.json({ branchId, receipts, funds: balances });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/masjid/receipts — new MSJ receipt (money roles only). */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    if (!masjidAccessForRole(user.role).canSeeMoney) {
      return NextResponse.json({ error: "مسجد کے حساب کی آپ کو اجازت نہیں ہے۔" }, { status: 403 });
    }
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const db = getDb();
    const branchId = await activeBranch(user);
    const result = await createMasjidReceipt(db, user, {
      branchId,
      fundCode: body.fundCode as FundCode,
      donorName: typeof body.donorName === "string" ? body.donorName : undefined,
      donorPhone: typeof body.donorPhone === "string" ? body.donorPhone : undefined,
      amountRs: Number(body.amountRs),
      paymentMethod: (body.paymentMethod as "cash" | "jazzcash" | "easypaisa" | "bank") ?? "cash",
      remarks: typeof body.remarks === "string" ? body.remarks : undefined,
      receivedDate: typeof body.receivedDate === "string" ? body.receivedDate : undefined,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
