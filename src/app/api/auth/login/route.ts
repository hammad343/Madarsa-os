import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { loginWithPin } from "@/lib/setup";

const loginSchema = z.object({
  userId: z.number().int().positive(),
  pin: z.string().regex(/^\d{4,6}$/, "PIN must be 4–6 digits."),
});

/** POST /api/auth/login — PIN login. 5 wrong PINs → 15-minute lockout. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid login data." }, { status: 400 });
  }
  const result = await loginWithPin(parsed.data.userId, parsed.data.pin);
  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: 401 });
  }
  const token = await createSession(result.userId, result.branchId);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions());
  return NextResponse.json({ ok: true });
}
