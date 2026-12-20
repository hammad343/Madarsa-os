import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { parseRsAmount } from "@/lib/money";
import { FINANCE_ROLES } from "@/lib/ledger";
import { createPledge, listPledges } from "@/lib/donors";

/** GET /api/donors/[id]/pledges — pledges of one donor. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const { id } = await params;
    const donorId = Number(id);
    if (!Number.isInteger(donorId) || donorId <= 0) {
      return NextResponse.json({ error: "عطیہ دہندہ نہیں ملا۔" }, { status: 404 });
    }
    const branchId = await getActiveBranchId(getDb(), user);
    const pledges = await listPledges(getDb(), branchId, donorId);
    return NextResponse.json({ pledges });
  } catch (e) {
    return apiError(e);
  }
}

const pledgeSchema = z.object({
  fundId: z.number().int().positive(),
  amountRs: z.union([z.number(), z.string()]),
  frequency: z.enum(["monthly", "one_time"]).optional(),
  dueDay: z.number().int().min(1).max(31).optional().nullable(),
});

/** POST /api/donors/[id]/pledges — add a pledge for this donor. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const { id } = await params;
    const donorId = Number(id);
    if (!Number.isInteger(donorId) || donorId <= 0) {
      return NextResponse.json({ error: "عطیہ دہندہ نہیں ملا۔" }, { status: 404 });
    }
    const body = await parseJsonBody(req);
    const parsed = pledgeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "درج کردہ معلومات درست نہیں ہیں۔" }, { status: 400 });
    }
    const amountPaisa = parseRsAmount(parsed.data.amountRs);
    if (amountPaisa === null) {
      return NextResponse.json({ error: "رقم درست نہیں ہے۔" }, { status: 400 });
    }
    const branchId = await getActiveBranchId(getDb(), user);
    const pledge = await createPledge(getDb(), { ...user, branchId }, {
      donorId,
      fundId: parsed.data.fundId,
      amountPaisa,
      frequency: parsed.data.frequency,
      dueDay: parsed.data.dueDay ?? null,
    });
    return NextResponse.json({ ok: true, pledge }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
