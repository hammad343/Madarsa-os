/**
 * Hostel client forms: add a room, assign a student, record a mess
 * expense, waive a boarding bill. Loading state + Urdu errors + retry.
 */
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorBox, LoadingBox } from "../ui";

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "ناکام ہوا۔");
  return data;
}

export function AddRoomForm() {
  const router = useRouter();
  const [roomNo, setRoomNo] = useState("");
  const [capacity, setCapacity] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const cap = Number(capacity);
    if (!roomNo.trim()) return setError("کمرے کا نمبر ضروری ہے۔");
    if (!Number.isInteger(cap) || cap < 0) return setError("گنجائش درست درج کریں۔");
    setBusy(true);
    try {
      await postJson("/api/hostel", { roomNo: roomNo.trim(), capacity: cap });
      setRoomNo("");
      setCapacity("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "محفوظ نہیں ہوا۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap gap-2 items-end">
      <label className="block">
        <span className="text-sm text-stone-600">کمرے کا نمبر *</span>
        <input value={roomNo} onChange={(e) => setRoomNo(e.target.value)} className="block border rounded-lg px-3 py-2 mt-1" placeholder="A-1" />
      </label>
      <label className="block">
        <span className="text-sm text-stone-600">گنجائش</span>
        <input value={capacity} onChange={(e) => setCapacity(e.target.value)} inputMode="numeric" className="block border rounded-lg px-3 py-2 mt-1 w-24" placeholder="4" />
      </label>
      <button type="submit" disabled={busy} className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-600 disabled:opacity-50">
        {busy ? "محفوظ ہو رہا ہے…" : "کمرہ شامل کریں"}
      </button>
      {error && <p className="text-red-700 text-sm w-full">{error}</p>}
    </form>
  );
}

interface StudentOption {
  id: number;
  name: string;
  isMustahiq: boolean;
}

export function AssignForm({ rooms }: { rooms: { id: number; roomNo: string }[] }) {
  const router = useRouter();
  const [students, setStudents] = useState<StudentOption[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [studentId, setStudentId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [charge, setCharge] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function loadStudents() {
    setLoadError("");
    fetch("/api/hostel/students")
      .then((r) => r.json())
      .then((d) => setStudents(d.students ?? []))
      .catch(() => setLoadError("طلبہ کی فہرست نہیں کھلی۔"));
  }

  useEffect(loadStudents, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!studentId || !roomId) return setError("طالب علم اور کمرہ چنیں۔");
    const chargeRs = charge === "" ? undefined : Number(charge);
    if (chargeRs !== undefined && (!Number.isFinite(chargeRs) || chargeRs < 0)) {
      return setError("بورڈنگ چارج درست درج کریں۔");
    }
    setBusy(true);
    try {
      await postJson("/api/hostel/assignments", {
        studentId: Number(studentId),
        roomId: Number(roomId),
        startDate,
        boardingChargeRs: chargeRs,
      });
      setStudentId("");
      setRoomId("");
      setCharge("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "محفوظ نہیں ہوا۔");
    } finally {
      setBusy(false);
    }
  }

  if (students === null) {
    return loadError ? (
      <ErrorBox error={loadError} onRetry={loadStudents} />
    ) : (
      <LoadingBox text="طلبہ کی فہرست کھل رہی ہے…" />
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap gap-2 items-end">
      <label className="block">
        <span className="text-sm text-stone-600">طالب علم *</span>
        <select value={studentId} onChange={(e) => setStudentId(e.target.value)} className="block border rounded-lg px-3 py-2 mt-1 bg-white">
          <option value="">— چنیں —</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} {s.isMustahiq ? "(مستحق)" : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-sm text-stone-600">کمرہ *</span>
        <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className="block border rounded-lg px-3 py-2 mt-1 bg-white">
          <option value="">— چنیں —</option>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.roomNo}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-sm text-stone-600">شروع تاریخ</span>
        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="block border rounded-lg px-3 py-2 mt-1" />
      </label>
      <label className="block">
        <span className="text-sm text-stone-600">ماہانہ بورڈنگ (روپے)</span>
        <input value={charge} onChange={(e) => setCharge(e.target.value)} inputMode="numeric" className="block border rounded-lg px-3 py-2 mt-1 w-32" placeholder="3000" />
      </label>
      <button type="submit" disabled={busy} className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-600 disabled:opacity-50">
        {busy ? "محفوظ ہو رہا ہے…" : "رہائش دیں"}
      </button>
      {error && <p className="text-red-700 text-sm w-full">{error}</p>}
    </form>
  );
}

export function MessExpenseForm() {
  const router = useRouter();
  const [fundCode, setFundCode] = useState("umoomi");
  const [category, setCategory] = useState("rashan");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [mixed, setMixed] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const amountRs = Number(amount);
    if (!Number.isFinite(amountRs) || amountRs <= 0) return setError("رقم درست درج کریں۔");
    setBusy(true);
    try {
      await postJson("/api/hostel/mess", {
        fundCode,
        category,
        amountRs,
        date,
        description: description.trim() || null,
        mixedMustahiq: mixed,
      });
      setAmount("");
      setDescription("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "محفوظ نہیں ہوا۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="border rounded-xl p-4 space-y-3">
      <h3 className="font-bold">نیا میس خرچ</h3>
      {error && <ErrorBox error={error} onRetry={() => setError("")} />}
      <div className="flex flex-wrap gap-2 items-end">
        <label className="block">
          <span className="text-sm text-stone-600">فنڈ *</span>
          <select value={fundCode} onChange={(e) => setFundCode(e.target.value)} className="block border rounded-lg px-3 py-2 mt-1 bg-white">
            <option value="umoomi">عمومی</option>
            <option value="sadqa">صدقہ</option>
            <option value="fitrana">فطرانہ</option>
            <option value="zakat">زکوٰۃ (صرف مستحق میس)</option>
          </select>
        </label>
        <label className="block">
          <span className="text-sm text-stone-600">مد *</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="block border rounded-lg px-3 py-2 mt-1 bg-white">
            <option value="rashan">راشن</option>
            <option value="gas">گیس</option>
            <option value="bijli">بجلی</option>
            <option value="cook">باورچی</option>
            <option value="other">دیگر</option>
          </select>
        </label>
        <label className="block">
          <span className="text-sm text-stone-600">رقم (روپے) *</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" className="block border rounded-lg px-3 py-2 mt-1 w-32" placeholder="5000" />
        </label>
        <label className="block">
          <span className="text-sm text-stone-600">تاریخ</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="block border rounded-lg px-3 py-2 mt-1" />
        </label>
        <label className="block flex-1 min-w-40">
          <span className="text-sm text-stone-600">تفصیل</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className="block w-full border rounded-lg px-3 py-2 mt-1" placeholder="تفصیل (اختیاری)" />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={mixed} onChange={(e) => setMixed(e.target.checked)} />
        مخلوط میس ہے (مستحق اور غیر مستحق دونوں کھاتے ہیں) — زکوٰۃ سے مخلوط میس کا خرچ منع ہے
      </label>
      <button type="submit" disabled={busy} className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-600 disabled:opacity-50">
        {busy ? "محفوظ ہو رہا ہے…" : "میس خرچ درج کریں"}
      </button>
    </form>
  );
}

export function WaiverButton({ billId, isMustahiq }: { billId: number; isMustahiq: boolean }) {
  const router = useRouter();
  const [fundCode, setFundCode] = useState(isMustahiq ? "zakat" : "umoomi");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function waive() {
    setError("");
    setBusy(true);
    try {
      await postJson("/api/hostel/waiver", { billId, fundCode });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "چھوٹ نہیں ہوئی۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <select
        value={fundCode}
        onChange={(e) => setFundCode(e.target.value)}
        className="border rounded-lg px-2 py-1 bg-white text-sm"
        aria-label="فنڈ"
      >
        <option value="umoomi">عمومی</option>
        <option value="sadqa">صدقہ</option>
        <option value="zakat">زکوٰۃ</option>
      </select>
      <button
        type="button"
        onClick={waive}
        disabled={busy}
        className="bg-amber-700 text-white px-3 py-1 rounded-lg text-sm hover:bg-amber-600 disabled:opacity-50"
      >
        {busy ? "…" : "معاف کریں"}
      </button>
      {error && <span className="text-red-700 text-xs block w-full">{error}</span>}
    </span>
  );
}
