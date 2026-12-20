import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { recordFeePayment } from "@/lib/fees";

/** POST /api/fees/bills/[id]/pay — record a payment ({amountRs, method}); issues a GEN receipt + ledger income. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "ڈیٹا درست نہیں۔" }, { status: 400 });
    const result = await recordFeePayment(user, Number(id), body);
    return NextResponse.json({ result }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
