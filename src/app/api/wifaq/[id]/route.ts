/**
 * GET /api/wifaq/[id] — one saved Wifaq form (branch-scoped).
 */
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError } from "@/lib/api-error";
import { getWifaqForm } from "@/lib/wifaq";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const { id } = await params;
    const formId = Number(id);
    if (!Number.isInteger(formId) || formId <= 0) {
      return NextResponse.json({ error: "فارم نہیں ملا۔" }, { status: 404 });
    }
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const form = await getWifaqForm(db, branchId, formId, user.role);
    if (!form) return NextResponse.json({ error: "فارم نہیں ملا۔" }, { status: 404 });
    return NextResponse.json({ form });
  } catch (e) {
    return apiError(e);
  }
}
