/**
 * GET /api/payroll?month=&year= — staff list with this month's payroll rows
 * and open-advance totals. Ustad gets an empty list (spec §7).
 * POST /api/payroll — add a staff member.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireRole, requireUser } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError, monthYearFromSearchParams, parseJsonBody } from "@/lib/api-error";
import { addStaff, listPayrollForMonth, listStaff, openAdvanceTotal } from "@/lib/payroll";
import { rsToPaisa } from "@/lib/format";

const STAFF_ROLES = ["ustad", "nazim", "accountant", "imam", "muazzin", "khadim", "other"] as const;

const addStaffSchema = z.object({
  name: z.string().min(1, "نام ضروری ہے۔").max(200),
  role: z.enum(STAFF_ROLES),
  salaryRs: z.number().int().min(0, "تنخواہ منفی نہیں ہو سکتی۔"),
  phone: z.string().max(30).optional().nullable(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ درست نہیں۔").optional().nullable(),
});

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    if (user.role === "ustad") {
      return NextResponse.json({ staff: [], month: 0, year: 0 });
    }
    await requireRole("muhtamim", "nazim", "accountant");
    const { month, year } = monthYearFromSearchParams(new URL(req.url).searchParams);
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const members = await listStaff(db, branchId);
    const payrollRows = await listPayrollForMonth(db, branchId, month, year);
    const staff = [];
    for (const m of members) {
      const payroll = payrollRows.find((p) => p.staffId === m.id) ?? null;
      const openAdvancePaisa = await openAdvanceTotal(db, branchId, m.id);
      staff.push({ ...m, payroll, openAdvancePaisa });
    }
    return NextResponse.json({ staff, month, year });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const body = await parseJsonBody(req);
    const parsed = addStaffSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "غلط ڈیٹا۔" }, { status: 400 });
    }
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const { id } = await addStaff(db, branchId, {
      name: parsed.data.name,
      role: parsed.data.role,
      salaryPaisa: rsToPaisa(parsed.data.salaryRs),
      phone: parsed.data.phone,
      joiningDate: parsed.data.joiningDate,
    });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return apiError(e);
  }
}
