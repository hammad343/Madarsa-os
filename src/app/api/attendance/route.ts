import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { getMonthlyReport, getRegister, markAllPresent, markRegister } from "@/lib/attendance";

/**
 * GET /api/attendance — daily register (?classId=&date=) or monthly report
 * (?classId=&year=&month=&report=1).
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const url = new URL(req.url);
    const classId = Number(url.searchParams.get("classId"));
    if (!classId) return NextResponse.json({ error: "درجہ چنیں۔" }, { status: 400 });
    if (url.searchParams.get("report") === "1") {
      const year = Number(url.searchParams.get("year"));
      const month = Number(url.searchParams.get("month"));
      const report = await getMonthlyReport(user, classId, year, month);
      return NextResponse.json({ report });
    }
    const date = url.searchParams.get("date") ?? new Date().toISOString().slice(0, 10);
    const register = await getRegister(user, classId, date);
    return NextResponse.json({ register });
  } catch (e) {
    return apiError(e);
  }
}

/**
 * POST /api/attendance — mark the register ({classId, date, marks: [...]})
 * or mark all present ({classId, date, allPresent: true}).
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "ڈیٹا درست نہیں۔" }, { status: 400 });
    if (body.allPresent === true) {
      const result = await markAllPresent(user, Number(body.classId), String(body.date));
      return NextResponse.json({ result });
    }
    const result = await markRegister(user, body);
    return NextResponse.json({ result });
  } catch (e) {
    return apiError(e);
  }
}
