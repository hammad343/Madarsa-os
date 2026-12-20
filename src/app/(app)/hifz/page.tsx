"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface Student {
  id: number;
  name: string;
  className: string | null;
}

interface RecentEntry {
  id: number;
  studentId: number;
  studentName: string;
  date: string;
  hijriDate: string | null;
  type: string;
  sabaqFrom: string | null;
  sabaqTo: string | null;
  paraNumber: number | null;
  remarks: string | null;
}

const HIFZ_UR: Record<string, string> = { sabaq: "سبق", sabqi: "سبقی", manzil: "منزل" };

/** Hifz page: pick a student, enter Sabaq / Sabqi / Manzil, see the recent feed. */
export default function HifzPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [studentId, setStudentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [saved, setSaved] = useState("");
  const [form, setForm] = useState({ type: "sabaq", date: new Date().toISOString().slice(0, 10), sabaqFrom: "", sabaqTo: "", paraNumber: "", remarks: "" });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [sRes, hRes] = await Promise.all([fetch("/api/students"), fetch("/api/hifz")]);
      const sData = await sRes.json().catch(() => ({}));
      const hData = await hRes.json().catch(() => ({}));
      if (!sRes.ok) throw new Error(sData.error ?? "طلبہ لوڈ نہیں ہوئے۔");
      setStudents(sData.students ?? []);
      setRecent(hData.entries ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ڈیٹا لوڈ نہیں ہوا۔");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setSaved("");
    if (!studentId) {
      setFormError("پہلے طالب علم چنیں۔");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/hifz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: Number(studentId),
          type: form.type,
          date: form.date,
          sabaqFrom: form.sabaqFrom.trim() || null,
          sabaqTo: form.sabaqTo.trim() || null,
          paraNumber: form.paraNumber ? Number(form.paraNumber) : null,
          remarks: form.remarks.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "حفظ کی انٹری محفوظ نہیں ہوئی۔");
      setSaved("حفظ کی انٹری محفوظ ہو گئی۔");
      setForm({ ...form, sabaqFrom: "", sabaqTo: "", paraNumber: "", remarks: "" });
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "حفظ کی انٹری محفوظ نہیں ہوئی۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="max-w-3xl mx-auto p-6">
      <header className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-3xl font-bold">حفظ</h1>
          <p className="text-stone-600 mt-1">سبق / سبقی / منزل کی روزانہ انٹری۔</p>
        </div>
        <Link href="/" className="text-teal-700 font-semibold">← ڈیش بورڈ</Link>
      </header>

      <nav className="flex gap-4 mb-4 text-teal-700 font-semibold">
        <Link href="/students">طلبہ</Link>
        <Link href="/attendance">حاضری</Link>
        <Link href="/fees">فیس</Link>
      </nav>

      {loading && <p className="bg-white rounded-xl border p-5 text-stone-600">کھل رہا ہے…</p>}
      {error && (
        <div className="bg-white rounded-xl border p-5 mb-4">
          <p className="text-red-700 mb-3">{error}</p>
          <button onClick={load} className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold">دوبارہ کوشش کریں</button>
        </div>
      )}

      {!loading && !error && (
        <>
          <form onSubmit={submit} className="bg-white rounded-xl border p-5 mb-4 space-y-4">
            <label className="block">
              <span className="block mb-1 font-semibold">طالب علم *</span>
              <select value={studentId} onChange={(e) => setStudentId(e.target.value)} required className="w-full border rounded-lg px-3 py-2 bg-white">
                <option value="">— چنیں —</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.className ? ` (${s.className})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block mb-1 font-semibold">قسم</span>
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="w-full border rounded-lg px-3 py-2 bg-white">
                  <option value="sabaq">سبق</option>
                  <option value="sabqi">سبقی</option>
                  <option value="manzil">منزل</option>
                </select>
              </label>
              <label className="block">
                <span className="block mb-1 font-semibold">تاریخ</span>
                <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required className="w-full border rounded-lg px-3 py-2" />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className="block">
                <span className="block mb-1 font-semibold">سے</span>
                <input value={form.sabaqFrom} onChange={(e) => setForm({ ...form, sabaqFrom: e.target.value })} className="w-full border rounded-lg px-3 py-2" placeholder="پارہ 3" />
              </label>
              <label className="block">
                <span className="block mb-1 font-semibold">تک</span>
                <input value={form.sabaqTo} onChange={(e) => setForm({ ...form, sabaqTo: e.target.value })} className="w-full border rounded-lg px-3 py-2" placeholder="رکوع 2" />
              </label>
              <label className="block">
                <span className="block mb-1 font-semibold">پارہ نمبر</span>
                <input type="number" min={1} max={30} value={form.paraNumber} onChange={(e) => setForm({ ...form, paraNumber: e.target.value })} className="w-full border rounded-lg px-3 py-2" />
              </label>
            </div>
            <label className="block">
              <span className="block mb-1 font-semibold">نوٹ</span>
              <input value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} className="w-full border rounded-lg px-3 py-2" />
            </label>
            {formError && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{formError}</p>}
            {saved && <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">{saved}</p>}
            <button type="submit" disabled={busy} className="w-full bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50">
              {busy ? "محفوظ ہو رہی ہے…" : "حفظ کی انٹری محفوظ کریں"}
            </button>
          </form>

          <section className="bg-white rounded-xl border p-5">
            <h2 className="text-xl font-bold mb-3">تازہ انٹریاں</h2>
            {recent.length === 0 && <p className="text-stone-600">ابھی کوئی حفظ کی انٹری نہیں۔</p>}
            <ul className="space-y-2">
              {recent.map((e) => (
                <li key={e.id} className="border rounded-lg px-3 py-2">
                  <div className="flex justify-between">
                    <Link href={`/students/${e.studentId}`} className="font-bold text-teal-700">{e.studentName}</Link>
                    <span className="text-stone-600">
                      {e.date}
                      {e.hijriDate ? ` · ${e.hijriDate}` : ""}
                    </span>
                  </div>
                  <p className="text-stone-600">
                    {HIFZ_UR[e.type] ?? e.type}
                    {e.sabaqFrom ? ` · ${e.sabaqFrom}` : ""}
                    {e.sabaqTo ? ` ← ${e.sabaqTo}` : ""}
                    {e.paraNumber ? ` · پارہ ${e.paraNumber}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
