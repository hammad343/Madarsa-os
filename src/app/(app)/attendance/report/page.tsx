"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface ClassRow {
  id: number;
  name: string;
  section: string | null;
}

interface ReportStudent {
  studentId: number;
  studentName: string;
  present: number;
  absent: number;
  leave: number;
  halfDay: number;
  percentage: number | null;
  flagged: boolean;
}

const MONTHS_UR = ["جنوری", "فروری", "مارچ", "اپریل", "مئی", "جون", "جولائی", "اگست", "ستمبر", "اکتوبر", "نومبر", "دسمبر"];

/** Monthly attendance report per class: per-student % and the <75% flag (exactly 75% is NOT flagged). */
export default function AttendanceReportPage() {
  const now = new Date();
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [classId, setClassId] = useState("");
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [rows, setRows] = useState<ReportStudent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/students/classes")
      .then((r) => r.json())
      .then((d) => setClasses(d.classes ?? []))
      .catch(() => setClasses([]));
  }, []);

  const load = useCallback(async () => {
    if (!classId) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/attendance?classId=${classId}&year=${year}&month=${month}&report=1`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "رپورٹ لوڈ نہیں ہوئی۔");
      setRows(data.report.students ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "رپورٹ لوڈ نہیں ہوئی۔");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [classId, year, month]);

  useEffect(() => {
    load();
  }, [load]);

  const flaggedCount = rows.filter((r) => r.flagged).length;

  return (
    <main className="max-w-3xl mx-auto p-6">
      <header className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-3xl font-bold">حاضری رپورٹ</h1>
          <p className="text-stone-600 mt-1">ماہانہ — ہر طالب علم کا فیصد، 75% سے نیچے پر نشان۔ چھٹی فیصد میں شامل نہیں۔</p>
        </div>
        <Link href="/" className="text-teal-700 font-semibold">← ڈیش بورڈ</Link>
      </header>

      <nav className="flex gap-4 mb-4 text-teal-700 font-semibold">
        <Link href="/attendance">روزانہ رجسٹر</Link>
        <Link href="/students">طلبہ</Link>
        <Link href="/fees">فیس</Link>
      </nav>

      <div className="bg-white rounded-xl border p-4 mb-4 flex flex-wrap gap-3">
        <label className="flex-1 min-w-40">
          <span className="block mb-1 font-semibold">درجہ</span>
          <select value={classId} onChange={(e) => setClassId(e.target.value)} className="w-full border rounded-lg px-3 py-2 bg-white">
            <option value="">— چنیں —</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.section ? ` (${c.section})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="block mb-1 font-semibold">مہینہ</span>
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="border rounded-lg px-3 py-2 bg-white">
            {MONTHS_UR.map((m, i) => (
              <option key={i + 1} value={i + 1}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="block mb-1 font-semibold">سال</span>
          <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-24 border rounded-lg px-3 py-2" />
        </label>
      </div>

      {!classId && <p className="bg-white rounded-xl border p-5 text-stone-600">پہلے درجہ چنیں۔</p>}
      {classId && loading && <p className="bg-white rounded-xl border p-5 text-stone-600">کھل رہا ہے…</p>}
      {classId && error && (
        <div className="bg-white rounded-xl border p-5 mb-4">
          <p className="text-red-700 mb-3">{error}</p>
          <button onClick={load} className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold">دوبارہ کوشش کریں</button>
        </div>
      )}
      {classId && !loading && !error && rows.length > 0 && (
        <div className="bg-white rounded-xl border overflow-x-auto">
          <div className="p-4 border-b flex justify-between">
            <span className="font-bold">{MONTHS_UR[month - 1]} {year}</span>
            <span className="text-stone-600">{flaggedCount} طالب علم 75% سے نیچے</span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-stone-600">
                <th className="text-right px-4 py-2">طالب علم</th>
                <th className="px-2 py-2">حاضر</th>
                <th className="px-2 py-2">غیر حاضر</th>
                <th className="px-2 py-2">چھٹی</th>
                <th className="px-2 py-2">آدھا دن</th>
                <th className="px-2 py-2">فیصد</th>
                <th className="px-2 py-2">نشان</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.studentId} className={`border-b ${r.flagged ? "bg-red-50" : ""}`}>
                  <td className="px-4 py-2 font-semibold">
                    <Link href={`/students/${r.studentId}`} className="text-teal-700">{r.studentName}</Link>
                  </td>
                  <td className="text-center px-2 py-2">{r.present}</td>
                  <td className="text-center px-2 py-2">{r.absent}</td>
                  <td className="text-center px-2 py-2">{r.leave}</td>
                  <td className="text-center px-2 py-2">{r.halfDay}</td>
                  <td className="text-center px-2 py-2 font-bold">{r.percentage === null ? "—" : `${r.percentage}%`}</td>
                  <td className="text-center px-2 py-2">{r.flagged ? <span className="text-red-700 font-bold">75% سے نیچے</span> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {classId && !loading && !error && rows.length === 0 && (
        <p className="bg-white rounded-xl border p-5 text-stone-600">اس درجے میں کوئی طالب علم نہیں۔</p>
      )}
    </main>
  );
}
