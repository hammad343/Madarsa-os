import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError } from "@/lib/api-error";
import { getBill } from "@/lib/fees";

/** GET /api/fees/bills/[id] — one bill with its payments. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const bill = await getBill(user, Number(id));
    return NextResponse.json({ bill });
  } catch (e) {
    return apiError(e);
  }
}
