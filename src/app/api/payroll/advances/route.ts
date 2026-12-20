/**
 * POST /api/payroll/advances — record a salary advance for a staff member.
 * GET /api/payroll/advances?staffId= — advances for one staff member.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { addAdvance, getStaffById, listAdvances } from "@/lib/payroll";
import { rsToPaisa } from "@/lib/format";

const schema = z.object({
  staffId: z.number().int().positive(),
  amountRs: z.number().int().positive("ایڈوانس کی رقم صفر سے زیادہ ہونی چاہیے۔"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ درست نہیں۔"),
  reason: z.string().max(500).optional().nullable(),
});

export async function GET(req: Request) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const staffId = Number(new URL(req.url).searchParams.get("staffId"));
    if (!Number.isInteger(staffId) || staffId <= 0) {
      return NextResponse.json({ error: "عملہ چنیں۔" }, { status: 400 });
    }
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const advances = await listAdvances(db, branchId, staffId);
    return NextResponse.json({ advances });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const body = await parseJsonBody(req);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "غلط ڈیٹا۔" }, { status: 400 });
    }
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const member = await getStaffById(db, branchId, parsed.data.staffId);
    if (!member) return NextResponse.json({ error: "عملہ نہیں ملا۔" }, { status: 404 });
    const { id } = await addAdvance(db, branchId, {
      staffId: parsed.data.staffId,
      amountPaisa: rsToPaisa(parsed.data.amountRs),
      date: parsed.data.date,
      reason: parsed.data.reason,
    });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return apiError(e);
  }
}
