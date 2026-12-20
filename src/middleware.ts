import { NextRequest, NextResponse } from "next/server";

// Keep in sync with SESSION_COOKIE in src/lib/auth.ts. Middleware runs on
// the Edge runtime, so it must NOT import auth.ts (node:crypto /
// next/headers are server-only) — it only checks cookie presence.
const SESSION_COOKIE = "madrasa_session";

/**
 * First layer of route protection: no session cookie → /login (except
 * /setup, /login and the auth/setup APIs themselves). This is NOT the
 * security boundary — pages and API routes still call requireUser(),
 * which verifies the session server-side. Middleware only redirects.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/setup") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/setup") ||
    pathname.startsWith("/_next")
  ) {
    return NextResponse.next();
  }
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
