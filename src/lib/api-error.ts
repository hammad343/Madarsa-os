/**
 * api-error.ts — THE shared error mapper for ALL API routes (integration:
 * module E's api-helpers.ts was deleted; its routes now use this file).
 * Maps the single FundRuleError (fund-rules.ts) → 400 with the Urdu
 * reason, auth errors → 401/403, anything else → 400/500. Also the
 * shared JSON-body parser and month/year query helper.
 */
import { NextResponse } from "next/server";
import { ForbiddenError, UnauthorizedError } from "./auth";
import { FundRuleError } from "./fund-rules";

/** Map thrown errors to JSON responses. FundRuleError (zakat lock) → 400 with the Urdu reason. */
export function apiError(e: unknown): NextResponse {
  if (e instanceof FundRuleError) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
  if (e instanceof UnauthorizedError) {
    return NextResponse.json({ error: "پہلے لاگ ان کریں۔" }, { status: 401 });
  }
  if (e instanceof ForbiddenError) {
    return NextResponse.json({ error: "آپ کو اس حصے کی اجازت نہیں ہے۔" }, { status: 403 });
  }
  if (e instanceof Error) {
    return NextResponse.json({ error: e.message || "کچھ غلط ہوا۔" }, { status: 400 });
  }
  return NextResponse.json({ error: "کچھ غلط ہوا۔" }, { status: 500 });
}

/** Parse a JSON request body; returns null when the body is not valid JSON. */
export async function parseJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  const body = await req.json().catch(() => null);
  if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
  return body as Record<string, unknown>;
}

/** Current month/year (Gregorian) as fallback for report queries. */
export function monthYearFromSearchParams(searchParams: URLSearchParams): { month: number; year: number } {
  const now = new Date();
  const month = Number(searchParams.get("month") ?? now.getMonth() + 1);
  const year = Number(searchParams.get("year") ?? now.getFullYear());
  return {
    month: month >= 1 && month <= 12 ? month : now.getMonth() + 1,
    year: year >= 2000 && year <= 2100 ? year : now.getFullYear(),
  };
}
