import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { runFirstSetup, SetupAlreadyCompleteError } from "@/lib/setup";

const setupSchema = z.object({
  madrasaName: z.string().trim().min(1).max(200),
  muhtamimName: z.string().trim().min(1).max(200),
  city: z.string().trim().max(100).optional(),
  pin: z.string().regex(/^\d{4,6}$/, "PIN must be 4–6 digits."),
});

/**
 * POST /api/setup — first-run setup. Runs ONCE: branch 1 + settings +
 * 8 funds + Muhtamim user in a single transaction, then signs the
 * Muhtamim in. Any later call is rejected.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = setupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid setup data." }, { status: 400 });
  }
  try {
    const { token } = await runFirstSetup(parsed.data);
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions());
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof SetupAlreadyCompleteError) {
      return NextResponse.json({ error: "Setup is already complete." }, { status: 409 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : "Setup failed." }, { status: 400 });
  }
}
