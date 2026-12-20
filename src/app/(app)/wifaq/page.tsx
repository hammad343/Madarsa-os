/**
 * /wifaq — Wifaq registration / exam forms. Auto-filled from student
 * records, with the missing-info checklist per student. Ustad sees EMPTY.
 */
import Link from "next/link";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { formatDateUr } from "@/lib/format";
import { listStudentsForWifaq, listWifaqForms } from "@/lib/wifaq";
import { UstadEmpty } from "../ui";
import { CreateFormButton } from "./wifaq-client";

export const dynamic = "force-dynamic";

export default async function WifaqPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  if (user.role === "ustad") return <UstadEmpty title="وفاق فارم" />;

  const db = getDb();
  const branchId = await getActiveBranchId(db, user);
  const [students, forms] = await Promise.all([
    listStudentsForWifaq(db, branchId, user.role),
    listWifaqForms(db, branchId, user.role),
  ]);

  return (
    <div>
      <h1 className="text-3xl font-bold mb-2">وفاق فارم</h1>
      <p className="text-stone-600 mb-5">
        فارم طالب علم کے ریکارڈ سے خود بھر جاتا ہے۔ جو معلومات غائب ہوں، وہ چیک لسٹ میں نظر آتی ہیں۔ شیئر واٹس ایپ
        لنک، کاپی یا ڈاؤن لوڈ سے ہوتا ہے — خودکار میسج نہیں بھیجا جاتا۔
      </p>

      {forms.length > 0 && (
        <section className="bg-white rounded-xl border p-5 mb-4">
          <h2 className="text-xl font-bold mb-3">محفوظ شدہ فارم</h2>
          <ul className="space-y-1 text-sm">
            {forms.map((f) => (
              <li key={f.id} className="flex flex-wrap justify-between gap-2 border-b last:border-0 py-2">
                <span>
                  <Link href={`/wifaq/${f.id}`} className="font-semibold text-teal-700 underline">
                    {f.studentName}
                  </Link>{" "}
                  — {f.formType === "exam" ? "امتحان" : "داخلہ"}
                  {f.examYear ? ` (${f.examYear})` : ""}
                </span>
                <span className="text-stone-600">
                  {f.status === "submitted" ? "جمع شدہ" : "مسودہ"}
                  {f.missingFields.length > 0 ? ` — ${f.missingFields.length} معلومات غائب` : " — مکمل"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">طلبہ — معلومات کی چیک لسٹ</h2>
        {students.length === 0 ? (
          <p className="text-stone-600">ابھی کوئی طالب علم درج نہیں ہے۔</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-stone-50 text-right">
                  <th className="p-2">طالب علم</th>
                  <th className="p-2">درجہ</th>
                  <th className="p-2">غائب معلومات</th>
                  <th className="p-2">فارم</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id} className="border-b last:border-0">
                    <td className="p-2 font-semibold">{s.name}</td>
                    <td className="p-2">{s.className ?? "—"}</td>
                    <td className="p-2">
                      {s.missingFields.length === 0 ? (
                        <span className="text-green-700 font-semibold">مکمل ✓</span>
                      ) : (
                        <span className="text-amber-700">{s.missingFields.map((m) => m.labelUr).join("، ")}</span>
                      )}
                    </td>
                    <td className="p-2">
                      <CreateFormButton studentId={s.id} studentName={s.name ?? ""} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-stone-500 mt-3">
          ب فارم / تاریخ پیدائش / پتہ استاد کو نہیں دکھائے جاتے — یہ معلومات صرف مہتمم، ناظم اور اکاؤنٹنٹ دیکھ
          سکتے ہیں۔
        </p>
      </section>
    </div>
  );
}
