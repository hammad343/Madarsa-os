/**
 * GET /api/wifaq — students with their missing-info checklists + saved forms.
 * POST /api/wifaq — save (or submit) a Wifaq form for a student; the
 * snapshot is rebuilt from the live student record.
 * Ustad gets empty lists (no Wifaq access, spec §7).
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireRole } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { listStudentsForWifaq, listWifaqForms, saveWifaqForm } from "@/lib/wifaq";

const schema = z.object({
  studentId: z.number().int().positive(),
  formType: z.enum(["registration", "exam"]),
  examYear: z.number().int().min(1300).max(1600).optional().nullable(),
  hijriYear: z.string().max(20).optional().nullable(),
  hijriDob: z.string().max(50).optional().nullable(),
  submit: z.boolean().optional(),
  notes: z.string().max(1000).optional().nullable(),
});

export async function GET() {
  try {
    const user = await requireRole("muhtamim", "nazim", "accountant");
    const db = getDb();
    const branchId = await getActiveBranchId(db, user);
    const [students, forms] = await Promise.all([
      listStudentsForWifaq(db, branchId, user.role),
      listWifaqForms(db, branchId, user.role),
    ]);
    return NextResponse.json({ students, forms });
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
    const result = await saveWifaqForm(db, branchId, parsed.data);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
