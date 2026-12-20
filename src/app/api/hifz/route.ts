import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { addHifzEntry, listHifzEntries, listRecentHifz } from "@/lib/hifz";

/** GET /api/hifz?studentId= — history for one student; no studentId → recent entries feed. */
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId");
    if (studentId) {
      const entries = await listHifzEntries(user, Number(studentId));
      return NextResponse.json({ entries });
    }
    const entries = await listRecentHifz(user, 30);
    return NextResponse.json({ entries });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/hifz — add a Sabaq / Sabqi / Manzil entry (Ustad: assigned students only). */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "ڈیٹا درست نہیں۔" }, { status: 400 });
    const entry = await addHifzEntry(user, body);
    return NextResponse.json({ entry }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
