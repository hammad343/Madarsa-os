/**
 * /wifaq/[id] — One saved Wifaq form: auto-filled fields, the missing-info
 * checklist, and WhatsApp / copy / download sharing.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { settings } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { getWifaqForm } from "@/lib/wifaq";
import { UstadEmpty } from "../../ui";
import { SubmitFormButton, WifaqShare } from "../wifaq-client";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export default async function WifaqFormPage({ params }: Params) {
  const user = await getCurrentUser();
  if (!user) return null;
  if (user.role === "ustad") return <UstadEmpty title="وفاق فارم" />;

  const { id } = await params;
  const formId = Number(id);
  if (!Number.isInteger(formId) || formId <= 0) notFound();

  const db = getDb();
  const branchId = await getActiveBranchId(db, user);
  const form = await getWifaqForm(db, branchId, formId, user.role);
  if (!form) notFound();

  const [setting] = await db
    .select({ madrasaName: settings.madrasaName })
    .from(settings)
    .where(eq(settings.branchId, branchId))
    .limit(1);
  const madrasaName = setting?.madrasaName ?? "مدرسہ";
  const s = form.snapshot;

  const fields: { label: string; value: string | null }[] = [
    { label: "طالب علم کا نام", value: s.studentName },
    { label: "درجہ / کلاس", value: s.className },
    { label: "والد کا نام", value: s.fatherName },
    { label: "سرپرست فون", value: s.guardianPhone },
    { label: "تاریخ پیدائش", value: s.dob },
    { label: "ہجری تاریخ پیدائش", value: s.hijriDob },
    { label: "ب فارم نمبر", value: s.bForm },
    { label: "پتہ", value: s.address },
    { label: "مستحق", value: s.isMustahiq ? "جی ہاں" : "نہیں" },
    { label: "داخلہ تاریخ", value: s.admissionDate },
    { label: "امتحانی سال", value: s.examYear ? String(s.examYear) : null },
    { label: "ہجری سال", value: s.hijriYear },
  ];

  return (
    <div>
      <Link href="/wifaq" className="text-teal-700 underline text-sm">
        ← وفاق فارم کی فہرست
      </Link>
      <h1 className="text-3xl font-bold mt-2">
        {form.studentName} — {form.formType === "exam" ? "امتحان فارم" : "داخلہ فارم"}
      </h1>
      <p className="text-stone-600">حیثیت: {form.status === "submitted" ? "جمع شدہ" : "مسودہ"}</p>

      {form.missingFields.length > 0 ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mt-4">
          <h2 className="font-bold text-amber-800 mb-2">غائب معلومات — مکمل کریں</h2>
          <ul className="list-disc pr-5 text-amber-800">
            {form.missingFields.map((m) => (
              <li key={m.key}>{m.labelUr}</li>
            ))}
          </ul>
          <p className="text-sm text-amber-700 mt-2">
            یہ معلومات طالب علم کے ریکارڈ میں شامل کریں، پھر فارم دوبارہ بنائیں۔
          </p>
        </div>
      ) : (
        <p className="bg-green-50 border border-green-200 text-green-800 rounded-xl p-4 mt-4 font-bold">
          فارم مکمل ہے ✓ — کوئی معلومات غائب نہیں۔
        </p>
      )}

      <section className="bg-white rounded-xl border p-5 mt-4">
        <h2 className="text-lg font-bold mb-3">فارم کی تفصیل</h2>
        <dl className="space-y-1 text-sm">
          {fields.map((f) => (
            <div key={f.label} className="flex justify-between gap-4 border-b last:border-0 py-1">
              <dt className="text-stone-600">{f.label}</dt>
              <dd className="font-semibold text-left">{f.value ?? "—"}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="bg-white rounded-xl border p-5 mt-4 space-y-3">
        <h2 className="text-lg font-bold">شیئر کریں</h2>
        <WifaqShare madrasaName={madrasaName} snapshot={s} />
        <p className="text-xs text-stone-500">
          واٹس ایپ لنک کھلنے پر آپ کو خود سینڈ کرنا پڑتا ہے — خودکار میسج نہیں بھیجا جاتا۔
        </p>
        {form.status !== "submitted" && (
          <SubmitFormButton studentId={form.studentId} formType={form.formType} />
        )}
      </section>
    </div>
  );
}
