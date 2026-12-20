import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import {
  createMasjidExpense,
  getFundBalances,
  getRecentMasjidExpenses,
  masjidAccessForRole,
  type FundCode,
  type MasjidExpenseCategory,
} from "@/lib/masjid";

async function activeBranch(user: Awaited<ReturnType<typeof requireUser>>) {
  const cookieStore = await cookies();
  const db = getDb();
  return resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
}

function deny() {
  return NextResponse.json({ error: "مسجد کے حساب کی آپ کو اجازت نہیں ہے۔" }, { status: 403 });
}

/** GET /api/masjid/expenses — recent masjid expenses + masjid funds. */
export async function GET() {
  try {
    const user = await requireUser();
    if (!masjidAccessForRole(user.role).canSeeMoney) return deny();
    const db = getDb();
    const branchId = await activeBranch(user);
    const [expenses, balances] = await Promise.all([
      getRecentMasjidExpenses(db, branchId, 20),
      getFundBalances(db, branchId, "masjid"),
    ]);
    return NextResponse.json({ branchId, expenses, funds: balances });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/masjid/expenses — new masjid expense (fund rules enforced server-side). */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    if (!masjidAccessForRole(user.role).canSeeMoney) return deny();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const db = getDb();
    const branchId = await activeBranch(user);
    const result = await createMasjidExpense(db, user, {
      branchId,
      fundCode: body.fundCode as FundCode,
      category: body.category as MasjidExpenseCategory,
      amountRs: Number(body.amountRs),
      date: typeof body.date === "string" ? body.date : undefined,
      description: typeof body.description === "string" ? body.description : undefined,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
