import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError } from "@/lib/api-error";
import { getDefaulters } from "@/lib/fees";

/** GET /api/fees/defaulters — students with unpaid/partial bills (arrears carried forward). */
export async function GET() {
  try {
    const user = await requireUser();
    const defaulters = await getDefaulters(user);
    return NextResponse.json({ defaulters });
  } catch (e) {
    return apiError(e);
  }
}
