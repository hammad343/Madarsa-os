import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { parseRsAmount } from "@/lib/money";
import { FINANCE_ROLES, listPendingTransfers, requestTransfer } from "@/lib/ledger";

/** GET /api/funds/transfers — pending transfers awaiting Nazim approval. */
export async function GET() {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const branchId = await getActiveBranchId(getDb(), user);
    const pending = await listPendingTransfers(getDb(), branchId);
    return NextResponse.json({ pending });
  } catch (e) {
    return apiError(e);
  }
}

const transferSchema = z.object({
  fromFundId: z.number().int().positive(),
  toFundId: z.number().int().positive(),
  amountRs: z.union([z.number(), z.string()]),
  description: z.string().max(500).optional(),
  date: z.string().optional(),
  hijriDate: z.string().max(50).optional(),
});

/**
 * POST /api/funds/transfers — request a transfer. Nazim/Muhtamim requests
 * execute immediately; Accountant requests stay PENDING until approved.
 * Zakat / madrasa↔masjid / negative-balance rules enforced server-side.
 */
export async function POST(req: Request) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const body = await parseJsonBody(req);
    const parsed = transferSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "درج کردہ معلومات درست نہیں ہیں۔" }, { status: 400 });
    }
    const amountPaisa = parseRsAmount(parsed.data.amountRs);
    if (amountPaisa === null) {
      return NextResponse.json({ error: "رقم درست نہیں ہے۔" }, { status: 400 });
    }
    const date = parsed.data.date ? new Date(parsed.data.date) : undefined;
    if (date && Number.isNaN(date.getTime())) {
      return NextResponse.json({ error: "تاریخ درست نہیں ہے۔" }, { status: 400 });
    }
    const branchId = await getActiveBranchId(getDb(), user);
    const result = await requestTransfer(getDb(), { ...user, branchId }, {
      fromFundId: parsed.data.fromFundId,
      toFundId: parsed.data.toFundId,
      amountPaisa,
      description: parsed.data.description,
      date,
      hijriDate: parsed.data.hijriDate,
    });
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
