"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface Head {
  id: number;
  name: string;
  amountPaisa: number;
  frequency: "monthly" | "annual" | "one_time";
  isActive: boolean;
}

const FREQ_UR: Record<string, string> = { monthly: "ماہانہ", annual: "سالانہ", one_time: "ایک دفعہ" };

function rs(paisa: number): string {
  return `Rs ${Math.floor(paisa / 100).toLocaleString("en-PK")}`;
}

/** Fee heads: monthly tuition, admission, hostel, mess… */
export default function FeeHeadsPage() {
  const [heads, setHeads] = useState<Head[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [saved, setSaved] = useState("");
  const [form, setForm] = useState({ name: "", amountRs: "", frequency: "monthly" });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setForbidden(false);
    try {
      const res = await fetch("/api/fees/heads");
      const data = await res.json().catch(() => ({}));
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) throw new Error(data.error ?? "فیس ہیڈز لوڈ نہیں ہوئے۔");
      setHeads(data.heads ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "فیس ہیڈز لوڈ نہیں ہوئے۔");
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
    if (!form.name.trim() || !form.amountRs || Number(form.amountRs) <= 0) {
      setFormError("نام اور درست رقم ضروری ہے۔");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/fees/heads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.name.trim(), amountRs: Number(form.amountRs), frequency: form.frequency }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "فیس ہیڈ محفوظ نہیں ہوا۔");
      setSaved("فیس ہیڈ محفوظ ہو گیا۔");
      setForm({ name: "", amountRs: "", frequency: "monthly" });
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "فیس ہیڈ محفوظ نہیں ہوا۔");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(head: Head) {
    try {
      const res = await fetch(`/api/fees/heads?id=${head.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !head.isActive }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "تبدیلی محفوظ نہیں ہوئی۔");
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تبدیلی محفوظ نہیں ہوئی۔");
    }
  }

  return (
    <main className="max-w-3xl mx-auto p-6">
      <header className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-3xl font-bold">فیس ہیڈز</h1>
          <p className="text-stone-600 mt-1">ماہانہ فیس، داخلہ فیس، ہاسٹل، میس…</p>
        </div>
        <Link href="/" className="text-teal-700 font-semibold">← ڈیش بورڈ</Link>
      </header>

      <nav className="flex gap-4 mb-4 text-teal-700 font-semibold">
        <Link href="/fees">بل اور ادائیگی</Link>
        <Link href="/students">طلبہ</Link>
      </nav>

      {forbidden && (
        <div className="bg-white rounded-xl border p-5">
          <p className="text-stone-600">فیس کا حصہ آپ کے کردار کے لیے بند ہے — یہاں کوئی ڈیٹا نہیں دکھایا جاتا۔</p>
        </div>
      )}
      {loading && <p className="bg-white rounded-xl border p-5 text-stone-600">کھل رہا ہے…</p>}
      {error && (
        <div className="bg-white rounded-xl border p-5 mb-4">
          <p className="text-red-700 mb-3">{error}</p>
          <button onClick={load} className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold">دوبارہ کوشش کریں</button>
        </div>
      )}

      {!forbidden && !loading && !error && (
        <>
          <form onSubmit={submit} className="bg-white rounded-xl border p-5 mb-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block mb-1 font-semibold">فیس کا نام *</span>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required className="w-full border rounded-lg px-3 py-2" placeholder="ماہانہ فیس" />
              </label>
              <label className="block">
                <span className="block mb-1 font-semibold">رقم (روپے) *</span>
                <input type="number" min={1} value={form.amountRs} onChange={(e) => setForm({ ...form, amountRs: e.target.value })} required className="w-full border rounded-lg px-3 py-2" />
              </label>
            </div>
            <label className="block">
              <span className="block mb-1 font-semibold">مدت</span>
              <select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })} className="w-full border rounded-lg px-3 py-2 bg-white">
                <option value="monthly">ماہانہ</option>
                <option value="annual">سالانہ (جنوری میں بل)</option>
                <option value="one_time">ایک دفعہ (خودکار بل نہیں)</option>
              </select>
            </label>
            {formError && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{formError}</p>}
            {saved && <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">{saved}</p>}
            <button type="submit" disabled={busy} className="w-full bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50">
              {busy ? "محفوظ ہو رہا ہے…" : "فیس ہیڈ محفوظ کریں"}
            </button>
          </form>

          <section className="bg-white rounded-xl border p-5">
            <h2 className="text-xl font-bold mb-3">موجودہ ہیڈز</h2>
            {heads.length === 0 && <p className="text-stone-600">ابھی کوئی فیس ہیڈ نہیں۔</p>}
            <ul className="space-y-2">
              {heads.map((h) => (
                <li key={h.id} className="border rounded-lg px-3 py-2 flex justify-between items-center">
                  <span>
                    <span className="font-bold">{h.name}</span> · {rs(h.amountPaisa)} · {FREQ_UR[h.frequency] ?? h.frequency}
                    {!h.isActive && <span className="text-stone-500"> · بند</span>}
                  </span>
                  <button onClick={() => toggle(h)} className="text-teal-700 font-semibold text-sm">
                    {h.isActive ? "بند کریں" : "چالو کریں"}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
