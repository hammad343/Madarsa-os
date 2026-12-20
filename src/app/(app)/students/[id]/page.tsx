"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

interface StudentDetail {
  id: number;
  name: string;
  fatherName: string | null;
  guardianPhone: string | null;
  className: string | null;
  ustadName: string | null;
  dob: string | null;
  bForm: string | null;
  address: string | null;
  isMustahiq: boolean;
  admissionDate: string | null;
  status: string;
  notes: string | null;
  hifz: { sabaq: number; sabqi: number; manzil: number; total: number };
  attendanceThisMonth: number | null;
  fees: { billedPaisa: number; paidPaisa: number; waivedPaisa: number; duePaisa: number; unpaidBills: number };
}

interface HifzEntry {
  id: number;
  date: string;
  hijriDate: string | null;
  type: string;
  sabaqFrom: string | null;
  sabaqTo: string | null;
  paraNumber: number | null;
  remarks: string | null;
}

const HIFZ_UR: Record<string, string> = { sabaq: "سبق", sabqi: "سبقی", manzil: "منزل" };

function rs(paisa: number): string {
  return `Rs ${Math.floor(paisa / 100).toLocaleString("en-PK")}`;
}

/** Student card: full record + Hifz entry form + history + attendance % + fee status. */
export default function StudentDetailPage() {
  const params = useParams();
  const id = String(params.id);
  const [student, setStudent] = useState<StudentDetail | null>(null);
  const [entries, setEntries] = useState<HifzEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hifzError, setHifzError] = useState("");
  const [hifzBusy, setHifzBusy] = useState(false);
  const [hifzForm, setHifzForm] = useState({ type: "sabaq", date: new Date().toISOString().slice(0, 10), sabaqFrom: "", sabaqTo: "", paraNumber: "", remarks: "" });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [sRes, hRes] = await Promise.all([fetch(`/api/students/${id}`), fetch(`/api/hifz?studentId=${id}`)]);
      const sData = await sRes.json().catch(() => ({}));
      const hData = await hRes.json().catch(() => ({}));
      if (!sRes.ok) throw new Error(sData.error ?? "طالب علم نہیں ملا۔");
      setStudent(sData.student);
      setEntries(hData.entries ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "طالب علم نہیں ملا۔");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function submitHifz(e: React.FormEvent) {
    e.preventDefault();
    setHifzError("");
    setHifzBusy(true);
    try {
      const res = await fetch("/api/hifz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: Number(id),
          type: hifzForm.type,
          date: hifzForm.date,
          sabaqFrom: hifzForm.sabaqFrom.trim() || null,
          sabaqTo: hifzForm.sabaqTo.trim() || null,
          paraNumber: hifzForm.paraNumber ? Number(hifzForm.paraNumber) : null,
          remarks: hifzForm.remarks.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "حفظ کی انٹری محفوظ نہیں ہوئی۔");
      setHifzForm({ ...hifzForm, sabaqFrom: "", sabaqTo: "", paraNumber: "", remarks: "" });
      await load();
    } catch (err) {
      setHifzError(err instanceof Error ? err.message : "حفظ کی انٹری محفوظ نہیں ہوئی۔");
    } finally {
      setHifzBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="max-w-3xl mx-auto p-6">
        <p className="bg-white rounded-xl border p-5 text-stone-600">کھل رہا ہے…</p>
      </main>
    );
  }

  if (error || !student) {
    return (
      <main className="max-w-3xl mx-auto p-6">
        <div className="bg-white rounded-xl border p-5">
          <p className="text-red-700 mb-3">{error || "طالب علم نہیں ملا۔"}</p>
          <button onClick={load} className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold ml-3">دوبارہ کوشش کریں</button>
          <Link href="/students" className="text-teal-700 font-semibold">← طلبہ کی فہرست</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-3xl mx-auto p-6">
      <header className="mb-4">
        <Link href="/students" className="text-teal-700 font-semibold">← طلبہ کی فہرست</Link>
        <h1 className="text-3xl font-bold mt-2">{student.name}</h1>
        <p className="text-stone-600 mt-1">
          {student.className ?? "درجہ نہیں"} {student.ustadName ? `· استاد: ${student.ustadName}` : ""}
          {student.isMustahiq ? " · مستحق" : ""}
        </p>
      </header>

      <section className="bg-white rounded-xl border p-5 mb-4">
        <h2 className="text-xl font-bold mb-3">ریکارڈ</h2>
        <dl className="space-y-1 text-stone-800">
          <div className="flex justify-between"><dt className="text-stone-500">والد کا نام</dt><dd>{student.fatherName ?? "—"}</dd></div>
          <div className="flex justify-between"><dt className="text-stone-500">سرپرست کا فون</dt><dd dir="ltr">{student.guardianPhone ?? "—"}</dd></div>
          <div className="flex justify-between"><dt className="text-stone-500">تاریخ پیدائش</dt><dd>{student.dob ?? "—"}</dd></div>
          <div className="flex justify-between"><dt className="text-stone-500">بی فارم</dt><dd dir="ltr">{student.bForm ?? "—"}</dd></div>
          <div className="flex justify-between"><dt className="text-stone-500">پتہ</dt><dd>{student.address ?? "—"}</dd></div>
          <div className="flex justify-between"><dt className="text-stone-500">داخلہ</dt><dd>{student.admissionDate ?? "—"}</dd></div>
          <div className="flex justify-between"><dt className="text-stone-500">حالت</dt><dd>{student.status === "active" ? "فعال" : student.status === "left" ? "چھوڑ گیا" : "فارغ"}</dd></div>
        </dl>
        {student.notes && <p className="text-stone-600 mt-3">{student.notes}</p>}
      </section>

      <section className="bg-white rounded-xl border p-5 mb-4">
        <h2 className="text-xl font-bold mb-3">خلاصہ</h2>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="bg-stone-50 rounded-lg p-3">
            <p className="text-2xl font-bold">{student.hifz.total}</p>
            <p className="text-stone-600 text-sm">حفظ انٹریاں (سبق {student.hifz.sabaq} · سبقی {student.hifz.sabqi} · منزل {student.hifz.manzil})</p>
          </div>
          <div className="bg-stone-50 rounded-lg p-3">
            <p className="text-2xl font-bold">{student.attendanceThisMonth === null ? "—" : `${student.attendanceThisMonth}%`}</p>
            <p className="text-stone-600 text-sm">اس مہینے کی حاضری</p>
          </div>
          <div className="bg-stone-50 rounded-lg p-3">
            <p className="text-2xl font-bold">{rs(student.fees.duePaisa)}</p>
            <p className="text-stone-600 text-sm">فیس بقایا ({student.fees.unpaidBills} بل)</p>
          </div>
        </div>
      </section>

      <section className="bg-white rounded-xl border p-5 mb-4">
        <h2 className="text-xl font-bold mb-3">حفظ کی انٹری</h2>
        <form onSubmit={submitHifz} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block mb-1 font-semibold">قسم</span>
              <select value={hifzForm.type} onChange={(e) => setHifzForm({ ...hifzForm, type: e.target.value })} className="w-full border rounded-lg px-3 py-2 bg-white">
                <option value="sabaq">سبق</option>
                <option value="sabqi">سبقی</option>
                <option value="manzil">منزل</option>
              </select>
            </label>
            <label className="block">
              <span className="block mb-1 font-semibold">تاریخ</span>
              <input type="date" value={hifzForm.date} onChange={(e) => setHifzForm({ ...hifzForm, date: e.target.value })} required className="w-full border rounded-lg px-3 py-2" />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="block mb-1 font-semibold">سے</span>
              <input value={hifzForm.sabaqFrom} onChange={(e) => setHifzForm({ ...hifzForm, sabaqFrom: e.target.value })} className="w-full border rounded-lg px-3 py-2" placeholder="پارہ 3" />
            </label>
            <label className="block">
              <span className="block mb-1 font-semibold">تک</span>
              <input value={hifzForm.sabaqTo} onChange={(e) => setHifzForm({ ...hifzForm, sabaqTo: e.target.value })} className="w-full border rounded-lg px-3 py-2" placeholder="رکوع 2" />
            </label>
            <label className="block">
              <span className="block mb-1 font-semibold">پارہ نمبر</span>
              <input type="number" min={1} max={30} value={hifzForm.paraNumber} onChange={(e) => setHifzForm({ ...hifzForm, paraNumber: e.target.value })} className="w-full border rounded-lg px-3 py-2" />
            </label>
          </div>
          <label className="block">
            <span className="block mb-1 font-semibold">نوٹ</span>
            <input value={hifzForm.remarks} onChange={(e) => setHifzForm({ ...hifzForm, remarks: e.target.value })} className="w-full border rounded-lg px-3 py-2" />
          </label>
          {hifzError && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{hifzError}</p>}
          <button type="submit" disabled={hifzBusy} className="w-full bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50">
            {hifzBusy ? "محفوظ ہو رہی ہے…" : "حفظ کی انٹری محفوظ کریں"}
          </button>
        </form>
      </section>

      <section className="bg-white rounded-xl border p-5">
        <h2 className="text-xl font-bold mb-3">حفظ کی تاریخ</h2>
        {entries.length === 0 && <p className="text-stone-600">ابھی کوئی حفظ کی انٹری نہیں۔</p>}
        <ul className="space-y-2">
          {entries.map((e) => (
            <li key={e.id} className="border rounded-lg px-3 py-2">
              <div className="flex justify-between">
                <span className="font-bold">{HIFZ_UR[e.type] ?? e.type}</span>
                <span className="text-stone-600">{e.date}{e.hijriDate ? ` · ${e.hijriDate}` : ""}</span>
              </div>
              <p className="text-stone-600">
                {e.sabaqFrom ? `${e.sabaqFrom} ← ` : ""}{e.sabaqTo ?? ""}
                {e.paraNumber ? ` · پارہ ${e.paraNumber}` : ""}
                {e.remarks ? ` · ${e.remarks}` : ""}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
