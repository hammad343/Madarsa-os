/**
 * active-branch.ts — SHARED helper (module D). Resolves the branch a
 * request operates on: the branch-switcher cookie wins for
 * Muhtamim/Nazim/Accountant; Ustad always stays on their own branch.
 * Uses module E's branch resolver (src/lib/branches.ts) — the one
 * mechanism for this in the repo — so module D pages follow the same
 * branch the shell's switcher shows.
 */
import { cookies } from "next/headers";
import type { Db } from "@/db";
import type { CurrentUser } from "./auth";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "./branches";

export async function getActiveBranchId(db: Db, user: CurrentUser): Promise<number> {
  const cookieStore = await cookies();
  return resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
}
