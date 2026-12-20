import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { parseRsAmount } from "@/lib/money";
import { FINANCE_ROLES } from "@/lib/ledger";
import { createReceipt, listReceipts } from "@/lib/receipts";

/** GET /api/receipts — receipt list with filters (fundId, series, donorId, from, to). */
export async function GET(req: Request) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const url = new URL(req.url);
    const fundId = Number(url.searchParams.get("fundId") ?? "");
    const series = url.searchParams.get("series");
    const donorId = Number(url.searchParams.get("donorId") ?? "");
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const validSeries = ["ZKT", "SDQ", "FTR", "TMR", "GEN", "MSJ"] as const;
    const branchId = await getActiveBranchId(getDb(), user);
    const receipts = await listReceipts(getDb(), branchId, {
      fundId: Number.isInteger(fundId) && fundId > 0 ? fundId : undefined,
      series: (validSeries as readonly string[]).includes(series ?? "")
        ? (series as (typeof validSeries)[number])
        : undefined,
      donorId: Number.isInteger(donorId) && donorId > 0 ? donorId : undefined,
      from: from ? new Date(`${from}T00:00:00`) : undefined,
      to: to ? new Date(`${to}T23:59:59`) : undefined,
    });
    return NextResponse.json({ receipts });
  } catch (e) {
    return apiError(e);
  }
}

const receiptSchema = z.object({
  fundId: z.number().int().positive(),
  donorId: z.number().int().positive().optional().nullable(),
  donorName: z.string().max(200).optional(),
  donorPhone: z.string().max(30).optional(),
  amountRs: z.union([z.number(), z.string()]),
  paymentMethod: z.enum(["cash", "jazzcash", "easypaisa", "bank"]).optional(),
  receivedDate: z.string().optional(),
  hijriDate: z.string().max(50).optional(),
  remarks: z.string().max(500).optional(),
});

/**
 * POST /api/receipts — new numbered receipt + matching ledger income
 * entry, in one transaction. Number is auto-allocated per branch+series.
 */
export async function POST(req: Request) {
  try {
    const user = await requireRole(...FINANCE_ROLES);
    const body = await parseJsonBody(req);
    const parsed = receiptSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "درج کردہ معلومات درست نہیں ہیں۔" }, { status: 400 });
    }
    const amountPaisa = parseRsAmount(parsed.data.amountRs);
    if (amountPaisa === null) {
      return NextResponse.json({ error: "رقم درست نہیں ہے۔" }, { status: 400 });
    }
    const receivedDate = parsed.data.receivedDate ? new Date(parsed.data.receivedDate) : undefined;
    if (receivedDate && Number.isNaN(receivedDate.getTime())) {
      return NextResponse.json({ error: "تاریخ درست نہیں ہے۔" }, { status: 400 });
    }
    const branchId = await getActiveBranchId(getDb(), user);
    const created = await createReceipt(getDb(), { ...user, branchId }, {
      fundId: parsed.data.fundId,
      donorId: parsed.data.donorId ?? null,
      donorName: parsed.data.donorName,
      donorPhone: parsed.data.donorPhone,
      amountPaisa,
      paymentMethod: parsed.data.paymentMethod,
      receivedDate,
      hijriDate: parsed.data.hijriDate,
      remarks: parsed.data.remarks,
    });
    return NextResponse.json({ ok: true, ...created }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
