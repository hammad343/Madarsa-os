import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { parseRsAmount } from "@/lib/money";
import { FINANCE_ROLES, createLedgerEntry, listLedgerEntries } from "@/lib/ledger";

/** GET /api/funds/entries — ledger list with filters (fundId, type, from, to). */
export async function GET(req: Request) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const url = new URL(req.url);
    const fundId = Number(url.searchParams.get("fundId") ?? "");
    const type = url.searchParams.get("type");
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const branchId = await getActiveBranchId(getDb(), user);
    const entries = await listLedgerEntries(getDb(), branchId, {
      fundId: Number.isInteger(fundId) && fundId > 0 ? fundId : undefined,
      type: type === "income" || type === "expense" || type === "transfer" ? type : undefined,
      from: from ? new Date(`${from}T00:00:00`) : undefined,
      to: to ? new Date(`${to}T23:59:59`) : undefined,
    });
    return NextResponse.json({ entries });
  } catch (e) {
    return apiError(e);
  }
}

const entrySchema = z.object({
  fundId: z.number().int().positive(),
  type: z.enum(["income", "expense"]),
  amountRs: z.union([z.number(), z.string()]),
  purpose: z
    .enum([
      "salary",
      "general-transfer",
      "masjid",
      "electricity",
      "construction",
      "general",
      "student-welfare",
      "mustahiq-food",
      "fee-waiver",
      "books",
      "maintenance",
    ])
    .optional(),
  description: z.string().max(500).optional(),
  date: z.string().optional(),
  hijriDate: z.string().max(50).optional(),
});

/** POST /api/funds/entries — new ledger income/expense (zakat lock enforced server-side). */
export async function POST(req: Request) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const body = await parseJsonBody(req);
    const parsed = entrySchema.safeParse(body);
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
    const entry = await createLedgerEntry(getDb(), { ...user, branchId }, {
      fundId: parsed.data.fundId,
      type: parsed.data.type,
      amountPaisa,
      purpose: parsed.data.purpose,
      description: parsed.data.description,
      date,
      hijriDate: parsed.data.hijriDate,
    });
    return NextResponse.json({ ok: true, entry }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
