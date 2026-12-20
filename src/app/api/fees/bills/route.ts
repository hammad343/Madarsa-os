import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { feeMonthSummary, generateMonthlyBills, listBills } from "@/lib/fees";

/** GET /api/fees/bills?month=&year=&studentId=&status= — bills + month summary (Ustad: EMPTY / 403). */
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const url = new URL(req.url);
    const month = url.searchParams.get("month");
    const year = url.searchParams.get("year");
    const studentId = url.searchParams.get("studentId");
    const status = url.searchParams.get("status") as "unpaid" | "partial" | "paid" | "waived" | null;
    const bills = await listBills(user, {
      month: month ? Number(month) : undefined,
      year: year ? Number(year) : undefined,
      studentId: studentId ? Number(studentId) : undefined,
      status: status ?? undefined,
    });
    const now = new Date();
    const summary = await feeMonthSummary(
      user,
      month ? Number(month) : now.getMonth() + 1,
      year ? Number(year) : now.getFullYear(),
    );
    return NextResponse.json({ bills, summary });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/fees/bills — generate the month's bills ({month, year}). */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "ڈیٹا درست نہیں۔" }, { status: 400 });
    const result = await generateMonthlyBills(user, Number(body.month), Number(body.year));
    return NextResponse.json({ result }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
