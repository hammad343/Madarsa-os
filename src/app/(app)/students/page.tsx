"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface Student {
  id: number;
  name: string;
  fatherName: string | null;
  guardianPhone: string | null;
  className: string | null;
  ustadName: string | null;
  isMustahiq: boolean;
  status: string;
  dob: string | null;
  bForm: string | null;
  address: string | null;
}

interface ClassRow {
  id: number;
  name: string;
  section: string | null;
}

/** Students list + add form. Ustad sees only assigned students, and
 * B-Form / DOB / address never reach this page for that role. */
export default function StudentsPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [classId, setClassId] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", classId: "", fatherName: "", guardianPhone: "", isMustahiq: false });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const q = new URLSearchParams();
      if (classId) q.set("classId", classId);
      if (search.trim()) q.set("search", search.trim());
      const [sRes, cRes] = await Promise.all([
        fetch(`/api/students?${q.toString()}`),
        fetch("/api/students/classes"),
      ]);
      const sData = await sRes.json().catch(() => ({}));
      const cData = await cRes.json().catch(() => ({}));
      if (!sRes.ok) throw new Error(sData.error ?? "طلبہ لوڈ نہیں ہوئے۔");
      setStudents(sData.students ?? []);
      setClasses(cData.classes ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "طلبہ لوڈ نہیں ہوئے۔");
    } finally {
      setLoading(false);
    }
  }, [classId, search]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    if (!form.name.trim()) {
      setFormError("نام ضروری ہے۔");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          classId: form.classId ? Number(form.classId) : null,
          fatherName: form.fatherName.trim() || null,
          guardianPhone: form.guardianPhone.trim() || null,
          isMustahiq: form.isMustahiq,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "طالب علم محفوظ نہیں ہوا۔");
      setForm({ name: "", classId: "", fatherName: "", guardianPhone: "", isMustahiq: false });
      setShowForm(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "طالب علم محفوظ نہیں ہوا۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="max-w-3xl mx-auto p-6">
      <header className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-3xl font-bold">طلبہ</h1>
          <p className="text-stone-600 mt-1">طالب علم شامل کریں، دیکھیں اور ان کا ریکارڈ کھولیں۔</p>
        </div>
        <Link href="/" className="text-teal-700 font-semibold">← ڈیش بورڈ</Link>
      </header>

      <nav className="flex gap-4 mb-4 text-teal-700 font-semibold">
        <Link href="/hifz">حفظ</Link>
        <Link href="/attendance">حاضری</Link>
        <Link href="/attendance/report">حاضری رپورٹ</Link>
        <Link href="/fees">فیس</Link>
      </nav>

      <div className="bg-white rounded-xl border p-4 mb-4 flex flex-wrap gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="نام یا والد کا نام تلاش کریں…"
          className="flex-1 min-w-40 border rounded-lg px-3 py-2"
        />
        <select value={classId} onChange={(e) => setClassId(e.target.value)} className="border rounded-lg px-3 py-2 bg-white">
          <option value="">تمام درجات</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.section ? ` (${c.section})` : ""}
            </option>
          ))}
        </select>
        <button onClick={() => setShowForm(!showForm)} className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-teal-800">
          {showForm ? "بند کریں" : "+ نیا طالب علم"}
        </button>
      </div>

      {showForm && (
        <form onSubmit={submit} className="bg-white rounded-xl border p-5 mb-4 space-y-4">
          <label className="block">
            <span className="block mb-1 font-semibold">نام *</span>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required className="w-full border rounded-lg px-3 py-2" />
          </label>
          <div className="grid grid-cols-2 gap-4">
            <label className="block">
              <span className="block mb-1 font-semibold">درجہ</span>
              <select value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })} className="w-full border rounded-lg px-3 py-2 bg-white">
                <option value="">— چنیں —</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block mb-1 font-semibold">والد کا نام</span>
              <input value={form.fatherName} onChange={(e) => setForm({ ...form, fatherName: e.target.value })} className="w-full border rounded-lg px-3 py-2" />
            </label>
          </div>
          <label className="block">
            <span className="block mb-1 font-semibold">سرپرست کا فون (WhatsApp)</span>
            <input value={form.guardianPhone} onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })} inputMode="tel" dir="ltr" className="w-full border rounded-lg px-3 py-2" placeholder="03xx-xxxxxxx" />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.isMustahiq} onChange={(e) => setForm({ ...form, isMustahiq: e.target.checked })} className="w-4 h-4" />
            <span className="font-semibold">مستحق ہے (زکوٰۃ چھوٹ کے لیے)</span>
          </label>
          {formError && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{formError}</p>}
          <button type="submit" disabled={busy} className="w-full bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50">
            {busy ? "محفوظ ہو رہا ہے…" : "طالب علم محفوظ کریں"}
          </button>
        </form>
      )}

      {loading && <p className="bg-white rounded-xl border p-5 text-stone-600">کھل رہا ہے…</p>}
      {error && (
        <div className="bg-white rounded-xl border p-5">
          <p className="text-red-700 mb-3">{error}</p>
          <button onClick={load} className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold">دوبارہ کوشش کریں</button>
        </div>
      )}
      {!loading && !error && students.length === 0 && (
        <p className="bg-white rounded-xl border p-5 text-stone-600">ابھی کوئی طالب علم نہیں — اوپر سے نیا طالب علم شامل کریں۔</p>
      )}
      {!loading && !error && students.length > 0 && (
        <ul className="space-y-3">
          {students.map((s) => (
            <li key={s.id} className="bg-white rounded-xl border p-4">
              <Link href={`/students/${s.id}`} className="block">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-lg">{s.name}</span>
                  {s.isMustahiq && <span className="text-xs bg-emerald-100 text-emerald-800 px-2 py-1 rounded-full font-bold">مستحق</span>}
                </div>
                <p className="text-stone-600 mt-1">
                  {s.className ?? "درجہ نہیں"} {s.ustadName ? `· استاد: ${s.ustadName}` : ""} {s.fatherName ? `· والد: ${s.fatherName}` : ""}
                </p>
                {s.guardianPhone && <p className="text-stone-600" dir="ltr">{s.guardianPhone}</p>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
