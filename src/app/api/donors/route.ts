import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { FINANCE_ROLES } from "@/lib/ledger";
import { createDonor, listDonors } from "@/lib/donors";

/** GET /api/donors — donor directory with lifetime totals. */
export async function GET() {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const branchId = await getActiveBranchId(getDb(), user);
    const donors = await listDonors(getDb(), branchId);
    return NextResponse.json({ donors });
  } catch (e) {
    return apiError(e);
  }
}

const donorSchema = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().max(30).optional(),
  address: z.string().max(1000).optional(),
  notes: z.string().max(1000).optional(),
});

/** POST /api/donors — add a donor to the directory. */
export async function POST(req: Request) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const body = await parseJsonBody(req);
    const parsed = donorSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "درج کردہ معلومات درست نہیں ہیں۔" }, { status: 400 });
    }
    const branchId = await getActiveBranchId(getDb(), user);
    const donor = await createDonor(getDb(), { ...user, branchId }, parsed.data);
    return NextResponse.json({ ok: true, donor }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
