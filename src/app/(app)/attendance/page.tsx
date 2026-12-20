"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface ClassRow {
  id: number;
  name: string;
  section: string | null;
  ustadName: string | null;
}

interface RegisterRow {
  studentId: number;
  studentName: string;
  fatherName: string | null;
  guardianPhone: string | null;
  status: "present" | "absent" | "leave" | "half_day" | null;
  note: string | null;
  absentWhatsAppLink: string | null;
}

const STATUS_UR: Record<string, string> = { present: "حاضر", absent: "غیر حاضر", leave: "چھٹی", half_day: "آدھا دن" };
const STATUS_ORDER = ["present", "absent", "leave", "half_day"] as const;

/** Client-side wa.me link (same text as the server's) so the link shows the moment "غیر حاضر" is tapped. */
function absentWaLink(phone: string | null, studentName: string, dateIso: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  const to = digits.startsWith("92") ? digits : digits.startsWith("0") ? `92${digits.slice(1)}` : digits;
  const msg = `السلام علیکم! آپ کے بچے ${studentName} آج ${dateIso} کو مدرسے میں غیر حاضر رہے ہیں۔ براہ کرم مطلع فرمائیں کہ بچہ کیوں نہیں آیا۔ شکریہ۔`;
  return `https://wa.me/${to}?text=${encodeURIComponent(msg)}`;
}

/** Daily attendance register per class: one-tap status, "Sab hazir", absent → parent wa.me link. */
export default function AttendancePage() {
  const today = new Date().toISOString().slice(0, 10);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState<RegisterRow[]>([]);
  const [hijriDate, setHijriDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [marks, setMarks] = useState<Record<number, string>>({});

  const loadClasses = useCallback(async () => {
    try {
      const res = await fetch("/api/students/classes");
      const data = await res.json().catch(() => ({}));
      if (res.ok) setClasses(data.classes ?? []);
    } catch {
      /* classes load failure surfaces on register load */
    }
  }, []);

  useEffect(() => {
    loadClasses();
  }, [loadClasses]);

  const loadRegister = useCallback(async () => {
    if (!classId) return;
    setLoading(true);
    setError("");
    setSaved("");
    try {
      const res = await fetch(`/api/attendance?classId=${classId}&date=${date}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "حاضری لوڈ نہیں ہوئی۔");
      setRows(data.register.rows ?? []);
      setHijriDate(data.register.hijriDate ?? "");
      const m: Record<number, string> = {};
      for (const r of data.register.rows ?? []) if (r.status) m[r.studentId] = r.status;
      setMarks(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حاضری لوڈ نہیں ہوئی۔");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [classId, date]);

  useEffect(() => {
    loadRegister();
  }, [loadRegister]);

  async function save(allPresent = false) {
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const body = allPresent
        ? { classId: Number(classId), date, allPresent: true }
        : {
            classId: Number(classId),
            date,
            marks: rows.map((r) => ({ studentId: r.studentId, status: marks[r.studentId] ?? "present" })),
          };
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "حاضری محفوظ نہیں ہوئی۔");
      setSaved(allPresent ? "پوری کلاس حاضر لگا دی گئی۔" : "حاضری محفوظ ہو گئی۔");
      await loadRegister();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حاضری محفوظ نہیں ہوئی۔");
    } finally {
      setBusy(false);
    }
  }

  const markedCount = Object.keys(marks).length;

  return (
    <main className="max-w-3xl mx-auto p-6">
      <header className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-3xl font-bold">حاضری</h1>
          <p className="text-stone-600 mt-1">روزانہ رجسٹر — ہر درجے کے لیے الگ۔</p>
        </div>
        <Link href="/" className="text-teal-700 font-semibold">← ڈیش بورڈ</Link>
      </header>

      <nav className="flex gap-4 mb-4 text-teal-700 font-semibold">
        <Link href="/students">طلبہ</Link>
        <Link href="/hifz">حفظ</Link>
        <Link href="/attendance/report">ماہانہ رپورٹ</Link>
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
                {c.ustadName ? ` — ${c.ustadName}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="block mb-1 font-semibold">تاریخ</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="border rounded-lg px-3 py-2" />
        </label>
      </div>

      {!classId && <p className="bg-white rounded-xl border p-5 text-stone-600">پہلے درجہ چنیں۔</p>}
      {classId && loading && <p className="bg-white rounded-xl border p-5 text-stone-600">کھل رہا ہے…</p>}
      {classId && error && (
        <div className="bg-white rounded-xl border p-5 mb-4">
          <p className="text-red-700 mb-3">{error}</p>
          <button onClick={loadRegister} className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold">دوبارہ کوشش کریں</button>
        </div>
      )}
      {saved && <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 mb-4">{saved}</p>}

      {classId && !loading && !error && rows.length > 0 && (
        <>
          <div className="bg-white rounded-xl border p-4 mb-4 flex items-center justify-between">
            <p className="font-semibold">
              {date}
              {hijriDate ? ` · ${hijriDate}` : ""} · {markedCount}/{rows.length} لگے
            </p>
            <button onClick={() => save(true)} disabled={busy} className="bg-emerald-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-emerald-800 disabled:opacity-50">
              سب حاضر
            </button>
          </div>
          <ul className="space-y-3 mb-4">
            {rows.map((r) => (
              <li key={r.studentId} className="bg-white rounded-xl border p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold">{r.studentName}</span>
                  <span className="text-stone-600 text-sm">{r.fatherName ? `والد: ${r.fatherName}` : ""}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {STATUS_ORDER.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setMarks({ ...marks, [r.studentId]: s })}
                      className={`px-3 py-1.5 rounded-lg border font-semibold ${
                        marks[r.studentId] === s ? "bg-teal-700 text-white border-teal-700" : "bg-white text-stone-700 hover:border-teal-700"
                      }`}
                    >
                      {STATUS_UR[s]}
                    </button>
                  ))}
                </div>
                {marks[r.studentId] === "absent" && (r.absentWhatsAppLink ?? absentWaLink(r.guardianPhone, r.studentName, date)) && (
                  <a href={(r.absentWhatsAppLink ?? absentWaLink(r.guardianPhone, r.studentName, date)) as string} target="_blank" rel="noreferrer" className="inline-block mt-2 text-sm bg-green-600 text-white px-3 py-1.5 rounded-lg font-bold">
                    والد کو WhatsApp پر اطلاع دیں
                  </a>
                )}
                {marks[r.studentId] === "absent" && !(r.absentWhatsAppLink ?? absentWaLink(r.guardianPhone, r.studentName, date)) && (
                  <p className="text-sm text-stone-500 mt-2">والد کا فون نمبر نہیں — WhatsApp اطلاع ممکن نہیں۔</p>
                )}
              </li>
            ))}
          </ul>
          <p className="text-sm text-stone-500 mb-3">WhatsApp خود نہیں بھیجتا — لنک کھلے گا، پیغام تیار ہوگا، آپ خود بھیجیں گے۔</p>
          <button onClick={() => save(false)} disabled={busy} className="w-full bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50">
            {busy ? "محفوظ ہو رہی ہے…" : "حاضری محفوظ کریں"}
          </button>
        </>
      )}
      {classId && !loading && !error && rows.length === 0 && (
        <p className="bg-white rounded-xl border p-5 text-stone-600">اس درجے میں کوئی فعال طالب علم نہیں۔</p>
      )}
    </main>
  );
}
