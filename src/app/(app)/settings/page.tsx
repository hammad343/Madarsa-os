import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { BRANCH_COOKIE, getBranchSettings, listBranchFunds, listBranchUsers, parseBranchCookie, resolveActiveBranchId } from "@/lib/branches";
import { fundLabelUr, formatRs } from "@/lib/format";
import { OpeningBalanceForm, RenameForm, UserForm } from "./SettingsForms";

export const dynamic = "force-dynamic";

/**
 * Settings — madrasa name, fund opening balances (with audit note),
 * role / PIN management. Muhtamim / Nazim only.
 */
export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "muhtamim" && user.role !== "nazim") redirect("/");

  const db = getDb();
  const cookieStore = await cookies();
  const branchId = await resolveActiveBranchId(db, user, parseBranchCookie(cookieStore.get(BRANCH_COOKIE)?.value));
  const [settingsRow, fundsList, usersList] = await Promise.all([
    getBranchSettings(db, branchId),
    listBranchFunds(db, branchId),
    listBranchUsers(db, branchId),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold">ترتیبات</h1>
        <p className="text-stone-600 mt-1">مدرسہ کا نام، فنڈز کے ابتدائی بیلنس اور صارفین کا انتظام۔</p>
      </header>

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">مدرسہ کا نام</h2>
        <RenameForm currentName={settingsRow?.madrasaName ?? ""} canEdit={user.role === "muhtamim"} />
      </section>

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">فنڈز کے ابتدائی بیلنس</h2>
        <p className="text-sm text-stone-600 mb-4">
          ابتدائی بیلنس رجسٹر سے ڈالیں — اندازہ نہیں۔ ہر تبدیلی کے ساتھ وجہ لکھنا ضروری ہے؛ تبدیلی آڈٹ کے
          لیے لیجر میں محفوظ ہوتی ہے (رقم نہیں ہلتی، صرف نوٹ درج ہوتا ہے)۔
        </p>
        {user.role !== "muhtamim" && (
          <p className="text-sm text-stone-500 mb-3">ابتدائی بیلنس صرف مہتمم بدل سکتا ہے۔</p>
        )}
        <ul className="space-y-4">
          {fundsList.map((f) => (
            <li key={f.id} className="border rounded-lg p-4">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-bold">{fundLabelUr(f.code)}</span>
                <span>موجودہ ابتدائی بیلنس: {formatRs(f.openingBalancePaisa)}</span>
              </div>
              {user.role === "muhtamim" && <OpeningBalanceForm fundId={f.id} fundName={fundLabelUr(f.code)} currentRs={Math.floor(f.openingBalancePaisa / 100)} />}
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">صارفین اور PIN</h2>
        <p className="text-sm text-stone-600 mb-4">
          ہر عہدے کا اپنا PIN ہوتا ہے (4–6 ہندسے)۔ PIN صرف ہیش کی صورت میں محفوظ ہوتا ہے — یہاں کبھی نظر نہیں آتا۔
        </p>
        <ul className="divide-y mb-4">
          {usersList.map((u) => (
            <li key={u.id} className="py-2 flex flex-wrap justify-between gap-2">
              <span>
                {u.name} · {u.role === "muhtamim" ? "مہتمم" : u.role === "nazim" ? "ناظم" : u.role === "ustad" ? "استاد" : "اکاؤنٹنٹ"}
              </span>
              <span className={u.isActive ? "text-green-700" : "text-red-700"}>{u.isActive ? "فعال" : "بند"}</span>
            </li>
          ))}
        </ul>
        <UserForm />
      </section>

      <p className="text-sm text-stone-500">
        واٹس ایپ کی حد: رسیدیں اور اطلاعات صرف ایک ٹیپ سے شیئر ہوتی ہیں (wa.me) — ایپ خود کوئی پیغام نہیں
        بھیجتی؛ آٹو سینڈ کے لیے پروڈکشن بیک اینڈ چاہیے، جو ابھی نہیں ہے۔
      </p>
    </div>
  );
}
