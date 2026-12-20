import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { apiError, parseJsonBody } from "@/lib/api-error";
import { createFeeHead, listFeeHeads, updateFeeHead } from "@/lib/fees";

/** GET /api/fees/heads — fee heads (Ustad: EMPTY / 403). */
export async function GET() {
  try {
    const user = await requireUser();
    const heads = await listFeeHeads(user);
    return NextResponse.json({ heads });
  } catch (e) {
    return apiError(e);
  }
}

/** POST /api/fees/heads — new fee head. */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "ڈیٹا درست نہیں۔" }, { status: 400 });
    const head = await createFeeHead(user, body);
    return NextResponse.json({ head }, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}

/** PATCH /api/fees/heads?id= — edit a fee head. */
export async function PATCH(req: Request) {
  try {
    const user = await requireUser();
    const url = new URL(req.url);
    const id = Number(url.searchParams.get("id"));
    if (!id) return NextResponse.json({ error: "فیس ہیڈ نہیں ملا۔" }, { status: 400 });
    const body = await parseJsonBody(req);
    if (!body) return NextResponse.json({ error: "ڈیٹا درست نہیں۔" }, { status: 400 });
    const head = await updateFeeHead(user, id, body);
    return NextResponse.json({ head });
  } catch (e) {
    return apiError(e);
  }
}
