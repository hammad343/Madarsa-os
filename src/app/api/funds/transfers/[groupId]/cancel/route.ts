import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { apiError } from "@/lib/api-error";
import { getDb } from "@/db";
import { getActiveBranchId } from "@/lib/active-branch";
import { cancelTransfer } from "@/lib/ledger";

/** POST /api/funds/transfers/[groupId]/cancel — Nazim (or Muhtamim) discards a pending transfer. */
export async function POST(_req: Request, { params }: { params: Promise<{ groupId: string }> }) {
  try {
    const user = await requireRole("nazim", "muhtamim");
    const { groupId } = await params;
    const branchId = await getActiveBranchId(getDb(), user);
    const result = await cancelTransfer(getDb(), { ...user, branchId }, decodeURIComponent(groupId));
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return apiError(e);
  }
}
