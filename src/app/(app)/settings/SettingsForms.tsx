"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

async function postJson(url: string, body: Record<string, unknown>, method = "POST") {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "کچھ غلط ہوا۔ دوبارہ کوشش کریں۔");
  return data;
}

function useFormState() {
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);
  return { error, setError, ok, setOk, busy, setBusy };
}

function FormMessage({ error, ok }: { error: string; ok: string }) {
  return (
    <>
      {error && (
        <p role="alert" className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm">
          {error}
        </p>
      )}
      {ok && (
        <p role="status" className="text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-sm">
          {ok}
        </p>
      )}
    </>
  );
}

const inputCls = "w-full border rounded-lg px-3 py-2 bg-white";
const btnCls = "bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-800 disabled:opacity-50";

/** Rename the madrasa (Muhtamim only). */
export function RenameForm({ currentName, canEdit }: { currentName: string; canEdit: boolean }) {
  const router = useRouter();
  const s = useFormState();
  const [name, setName] = useState(currentName);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    s.setError("");
    s.setOk("");
    if (!name.trim()) {
      s.setError("مدرسہ کا نام درج کرنا ضروری ہے۔");
      return;
    }
    s.setBusy(true);
    try {
      await postJson("/api/settings", { madrasaName: name });
      s.setOk("نام محفوظ ہو گیا۔");
      router.refresh();
    } catch (err) {
      s.setError(err instanceof Error ? err.message : "کچھ غلط ہوا۔");
    } finally {
      s.setBusy(false);
    }
  }

  if (!canEdit) return <p className="text-stone-600">موجودہ نام: {currentName || "—"} (نام صرف مہتمم بدل سکتا ہے)۔</p>;

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block">
        <span className="block mb-1 font-semibold text-sm">مدرسہ کا نام</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} />
      </label>
      <FormMessage error={s.error} ok={s.ok} />
      <button type="submit" disabled={s.busy} className={btnCls}>
        {s.busy ? "محفوظ ہو رہا ہے…" : "نام محفوظ کریں"}
      </button>
    </form>
  );
}

/** Edit one fund's opening balance — requires an audit note. */
export function OpeningBalanceForm({ fundId, fundName, currentRs }: { fundId: number; fundName: string; currentRs: number }) {
  const router = useRouter();
  const s = useFormState();
  const [newOpeningRs, setNewOpeningRs] = useState(String(currentRs));
  const [note, setNote] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    s.setError("");
    s.setOk("");
    if (!note.trim()) {
      s.setError("تبدیلی کی وجہ (آڈٹ نوٹ) لکھنا ضروری ہے۔");
      return;
    }
    const amount = Number(newOpeningRs);
    if (!Number.isFinite(amount) || amount < 0) {
      s.setError("ابتدائی بیلنس صفر یا اس سے زیادہ ہونا چاہیے۔");
      return;
    }
    s.setBusy(true);
    try {
      await postJson("/api/settings/opening", { fundId, newOpeningRs: amount, note });
      s.setOk(`${fundName} کا ابتدائی بیلنس محفوظ ہو گیا (آڈٹ نوٹ لیجر میں درج ہے)۔`);
      router.refresh();
    } catch (err) {
      s.setError(err instanceof Error ? err.message : "کچھ غلط ہوا۔");
    } finally {
      s.setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="block">
          <span className="block mb-1 text-xs font-semibold">نیا ابتدائی بیلنس (Rs)</span>
          <input type="number" min="0" value={newOpeningRs} onChange={(e) => setNewOpeningRs(e.target.value)} className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 text-xs font-semibold">وجہ (آڈٹ نوٹ) — لازمی</span>
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} required className={inputCls} placeholder="مثلاً: رجسٹر سے تصدیق شدہ" />
        </label>
      </div>
      <FormMessage error={s.error} ok={s.ok} />
      <button type="submit" disabled={s.busy} className="bg-stone-700 text-white px-3 py-1.5 rounded-lg text-sm hover:bg-stone-800 disabled:opacity-50">
        {s.busy ? "محفوظ ہو رہا ہے…" : "بیلنس محفوظ کریں"}
      </button>
    </form>
  );
}

/** Create a user with a role + PIN (Muhtamim / Nazim only). */
export function UserForm() {
  const router = useRouter();
  const s = useFormState();
  const [name, setName] = useState("");
  const [role, setRole] = useState("ustad");
  const [pin, setPin] = useState("");
  const [phone, setPhone] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    s.setError("");
    s.setOk("");
    if (!/^\d{4,6}$/.test(pin)) {
      s.setError("PIN چار سے چھ ہندسوں کا ہونا چاہیے۔");
      return;
    }
    s.setBusy(true);
    try {
      await postJson("/api/settings/users", { name, role, pin, phone });
      s.setOk("صارف بن گیا۔");
      setName("");
      setPin("");
      setPhone("");
      router.refresh();
    } catch (err) {
      s.setError(err instanceof Error ? err.message : "کچھ غلط ہوا۔");
    } finally {
      s.setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <h3 className="font-bold">نیا صارف بنائیں</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">نام</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">عہدہ</span>
          <select value={role} onChange={(e) => setRole(e.target.value)} className={inputCls}>
            <option value="muhtamim">مہتمم</option>
            <option value="nazim">ناظم</option>
            <option value="ustad">استاد</option>
            <option value="accountant">اکاؤنٹنٹ</option>
          </select>
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">PIN (4–6 ہندسے)</span>
          <input type="password" dir="ltr" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} required className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">فون</span>
          <input type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} />
        </label>
      </div>
      <FormMessage error={s.error} ok={s.ok} />
      <button type="submit" disabled={s.busy} className={btnCls}>
        {s.busy ? "بن رہا ہے…" : "صارف بنائیں"}
      </button>
    </form>
  );
}
