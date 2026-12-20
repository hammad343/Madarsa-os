import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { getNamazTimings, masjidAccessForRole, setNamazTimings } from "@/lib/masjid";

async function activeBranch(user: Awaited<ReturnType<typeof requireUser>>) {
  const cookieStore = await cookies();
  const db = getDb();
  return resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
}

/** GET /api/masjid/timings — today's namaz timings (+ Jumu'ah). Every role may read. */
export async function GET() {
  try {
    const user = await requireUser();
    if (!masjidAccessForRole(user.role).canSeeTimings) {
      return NextResponse.json({ error: "اجازت نہیں ہے۔" }, { status: 403 });
    }
    const db = getDb();
    const branchId = await activeBranch(user);
    const timings = await getNamazTimings(db, branchId);
    return NextResponse.json({ branchId, timings });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/masjid/timings — set timings (Muhtamim / Nazim only). */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    if (!masjidAccessForRole(user.role).canEditTimings) {
      return NextResponse.json({ error: "نماز کے اوقات صرف مہتمم یا ناظم بدل سکتے ہیں۔" }, { status: 403 });
    }
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "درخواست درست نہیں ہے۔" }, { status: 400 });
    const db = getDb();
    const branchId = await activeBranch(user);
    const str = (k: string) => (typeof body[k] === "string" ? body[k] : undefined);
    const result = await setNamazTimings(db, user, {
      branchId,
      date: str("date"),
      fajr: str("fajr"),
      zuhr: str("zuhr"),
      asr: str("asr"),
      maghrib: str("maghrib"),
      isha: str("isha"),
      jumuahTime: str("jumuahTime"),
      jumuahKhateeb: str("jumuahKhateeb"),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
