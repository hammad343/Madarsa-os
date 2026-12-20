import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { BRANCH_COOKIE, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { listNotices, NOTICE_AUDIENCE_LABELS_UR } from "@/lib/notices";
import { NoticeForm } from "./NoticeForms";

export const dynamic = "force-dynamic";

/**
 * Notices — list on this page (and on the dashboard); Muhtamim / Nazim
 * post and manage them. GAP DECISION: notices exist; audience is a label
 * for who the notice is for (students don't log in), not an access filter
 * — all active notices are visible to every logged-in role.
 */
export default async function NoticesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const db = getDb();
  const cookieStore = await cookies();
  const branchId = await resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
  const canManage = user.role === "muhtamim" || user.role === "nazim";
  const rows = await listNotices(db, branchId, canManage);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold">نوٹس</h1>
        <p className="text-stone-600 mt-1">اعلانات — ڈیش بورڈ پر بھی نظر آتے ہیں۔</p>
      </header>

      {canManage && (
        <section className="bg-white rounded-xl border p-5">
          <h2 className="text-xl font-bold mb-3">نیا نوٹس لگائیں</h2>
          <NoticeForm />
        </section>
      )}

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">نوٹس کی فہرست</h2>
        {rows.length === 0 && <p className="text-stone-500">ابھی کوئی نوٹس نہیں ہے۔</p>}
        <ul className="space-y-3">
          {rows.map((n) => (
            <li key={n.id} className={`border rounded-lg p-4 ${n.isActive ? "" : "opacity-60"}`}>
              <div className="flex flex-wrap justify-between gap-2">
                <strong>{n.title}</strong>
                <span className="text-sm text-stone-500">
                  {NOTICE_AUDIENCE_LABELS_UR[n.audience as keyof typeof NOTICE_AUDIENCE_LABELS_UR] ?? n.audience}
                  {n.isActive ? "" : " · چھپا ہوا"}
                </span>
              </div>
              <p className="mt-1 whitespace-pre-wrap">{n.body}</p>
              <p className="text-xs text-stone-400 mt-2">{new Date(n.postedAt).toLocaleString("en-PK")}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
