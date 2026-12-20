/**
 * notices.ts — Notices (module E).
 *
 * GAP DECISION (spec §2.19 / §3.20 — the demo has no notices screen on
 * record): notices EXIST. Muhtamim / Nazim post them; they show on the
 * dashboard for every logged-in role and on a manage page.
 *
 * Audience is a LABEL for who the notice is for, not an access filter:
 * students do not log in, so a "students" notice is shown to staff (who
 * relay it) and to the Ustad. Filtering notices away from a role would
 * hide announcements the staff need to pass on — so all active notices
 * are visible to all roles; the manage page is Muhtamim / Nazim only.
 */

import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { notices } from "@/db/schema";
import { FundRuleError } from "./fund-rules";
import type { Role } from "./masjid";

export type NoticeAudience = "all" | "staff" | "students";

export const NOTICE_AUDIENCE_LABELS_UR: Record<NoticeAudience, string> = {
  all: "سب کے لیے",
  staff: "عملے کے لیے",
  students: "طلبہ کے لیے",
};

export interface SessionUser {
  id: number;
  branchId: number;
  name: string;
  role: Role;
}

/** Visible to every logged-in role — see the gap decision above. */
export function visibleNoticesForRole<T extends { isActive: boolean }>(rows: T[], _role: Role): T[] {
  return rows.filter((r) => r.isActive);
}

export function validateNoticeInput(input: { title?: string; body?: string; audience?: string }): {
  ok: boolean;
  error: string;
} {
  if (!input.title?.trim()) return { ok: false, error: "نوٹس کا عنوان درج کرنا ضروری ہے۔" };
  if (!input.body?.trim()) return { ok: false, error: "نوٹس کا متن درج کرنا ضروری ہے۔" };
  if (!["all", "staff", "students"].includes(input.audience ?? "")) {
    return { ok: false, error: "سامعین درست چنیں۔" };
  }
  return { ok: true, error: "" };
}

/** Active notices for a branch, newest first (dashboard + manage page). */
export async function listNotices(db: Db, branchId: number, includeInactive = false) {
  const rows = await db
    .select()
    .from(notices)
    .where(
      includeInactive
        ? eq(notices.branchId, branchId)
        : and(eq(notices.branchId, branchId), eq(notices.isActive, true)),
    )
    .orderBy(desc(notices.postedAt));
  return rows;
}

export interface CreateNoticeInput {
  branchId: number;
  title: string;
  body: string;
  audience: NoticeAudience;
}

/** Post a notice — Muhtamim / Nazim only. */
export async function createNotice(db: Db, user: SessionUser, input: CreateNoticeInput) {
  if (user.role !== "muhtamim" && user.role !== "nazim") {
    throw new FundRuleError("نوٹس صرف مہتمم یا ناظم لگا سکتا ہے۔");
  }
  const check = validateNoticeInput(input);
  if (!check.ok) throw new FundRuleError(check.error);
  const [row] = await db
    .insert(notices)
    .values({
      branchId: input.branchId,
      title: input.title.trim(),
      body: input.body.trim(),
      audience: input.audience,
      postedById: user.id,
      isActive: true,
    })
    .returning({ id: notices.id });
  return { noticeId: row.id };
}

/** Hide / restore a notice — Muhtamim / Nazim only. */
export async function setNoticeActive(db: Db, user: SessionUser, branchId: number, noticeId: number, isActive: boolean) {
  if (user.role !== "muhtamim" && user.role !== "nazim") {
    throw new FundRuleError("نوٹس صرف مہتمم یا ناظم بدل سکتا ہے۔");
  }
  const [row] = await db
    .select()
    .from(notices)
    .where(and(eq(notices.id, noticeId), eq(notices.branchId, branchId)))
    .limit(1);
  if (!row) throw new FundRuleError("نوٹس نہیں ملا۔");
  await db.update(notices).set({ isActive }).where(eq(notices.id, noticeId));
  return { ok: true };
}
