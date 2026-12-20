import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { FINANCE_ROLES } from "@/lib/ledger";
import { setPledgeStatus } from "@/lib/donors";

const statusSchema = z.object({
  status: z.enum(["active", "fulfilled", "cancelled"]),
});

/** PATCH /api/donors/pledges/[pledgeId] — set a pledge's status. */
export async function PATCH(req: Request, { params }: { params: Promise<{ pledgeId: string }> }) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const { pledgeId } = await params;
    const id = Number(pledgeId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "وعدہ نہیں ملا۔" }, { status: 404 });
    }
    const body = await parseJsonBody(req);
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "درج کردہ معلومات درست نہیں ہیں۔" }, { status: 400 });
    }
    const branchId = await getActiveBranchId(getDb(), user);
    const pledge = await setPledgeStatus(getDb(), { ...user, branchId }, id, parsed.data.status);
    return NextResponse.json({ ok: true, pledge });
  } catch (e) {
    return apiError(e);
  }
}
