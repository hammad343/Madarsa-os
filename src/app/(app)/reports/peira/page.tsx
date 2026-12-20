/**
 * /reports/peira — PEIRA export (profile + funds summary + student list)
 * as downloadable text and CSV. Export-only — no import, no editing here.
 * Ustad sees EMPTY (spec §7).
 */
import Link from "next/link";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { getActiveBranchId } from "@/lib/active-branch";
import { formatRs } from "@/lib/format";
import { buildPeiraText, getPeiraData } from "@/lib/reports";
import { UstadEmpty } from "../../ui";

export const dynamic = "force-dynamic";

export default async function PeiraPage() {
  const user = await getCurrentUser();
  if (!user) return null;
  if (user.role === "ustad") return <UstadEmpty title="PEIRA ایکسپورٹ" />;

  const db = getDb();
  const branchId = await getActiveBranchId(db, user);
  const data = await getPeiraData(db, branchId);
  const preview = buildPeiraText(data);

  return (
    <div>
      <Link href="/reports" className="text-teal-700 underline text-sm">
        ← کمیٹی رپورٹس
      </Link>
      <h1 className="text-3xl font-bold mt-2">PEIRA ایکسپورٹ</h1>
      <p className="text-stone-600 mb-5">
        مدرسہ کی پروفائل، فنڈز کا خلاصہ اور طلبہ کی فہرست — صرف ایکسپورٹ، اس میں ترمیم نہیں ہوتی۔
      </p>

      <div className="flex flex-wrap gap-2 mb-4">
        <a
          href="/api/reports/peira?format=text"
          className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-600"
        >
          ٹیکسٹ ڈاؤن لوڈ کریں (.txt)
        </a>
        <a
          href="/api/reports/peira?format=csv"
          className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-600"
        >
          CSV ڈاؤن لوڈ کریں (.csv)
        </a>
      </div>

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">پیش نظارہ</h2>
        <dl className="space-y-1 text-sm mb-4">
          <div className="flex justify-between border-b py-1">
            <dt className="text-stone-600">مدرسہ</dt>
            <dd className="font-semibold">{data.madrasaName}</dd>
          </div>
          <div className="flex justify-between border-b py-1">
            <dt className="text-stone-600">شاخ</dt>
            <dd className="font-semibold">{data.branchName}</dd>
          </div>
          <div className="flex justify-between border-b py-1">
            <dt className="text-stone-600">طلبہ (فعال)</dt>
            <dd className="font-semibold">{data.students.length}</dd>
          </div>
        </dl>
        <h3 className="font-bold mb-2">فنڈز کا خلاصہ</h3>
        <ul className="text-sm space-y-1 mb-4">
          {data.funds.map((f) => (
            <li key={f.fundId} className="flex justify-between border-b last:border-0 py-1">
              <span>{f.fundNameUr}</span>
              <span>
                ابتدائی {formatRs(f.openingPaisa)} — اختتامی {formatRs(f.closingPaisa)}
              </span>
            </li>
          ))}
        </ul>
        <h3 className="font-bold mb-2">ٹیکسٹ پیش نظارہ</h3>
        <pre className="bg-stone-50 border rounded-lg p-4 text-sm whitespace-pre-wrap font-naskh overflow-x-auto">
          {preview}
        </pre>
      </section>
    </div>
  );
}
