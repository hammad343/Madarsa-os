"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * First-run setup — shown ONCE. Creates branch 1 + settings + the 8 funds
 * + the Muhtamim user in one transaction, then signs the Muhtamim in.
 * After this, /setup is closed forever (the API rejects it).
 */
export default function SetupPage() {
  const router = useRouter();
  const [madrasaName, setMadrasaName] = useState("");
  const [muhtamimName, setMuhtamimName] = useState("");
  const [city, setCity] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!/^\d{4,6}$/.test(pin)) {
      setError("PIN صرف 4 سے 6 ہندسوں کا ہو۔");
      return;
    }
    if (pin !== pin2) {
      setError("دونوں PIN ایک جیسے نہیں ہیں۔");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ madrasaName, muhtamimName, city, pin }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "سیٹ اپ ناکام ہوا۔ دوبارہ کوشش کریں۔");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <main className="max-w-md mx-auto p-6">
      <h1 className="text-3xl font-bold mb-2">مدرسہ OS — پہلی بار سیٹ اپ</h1>
      <p className="text-stone-600 mb-6">
        مدرسے کا نام، مہتمم کا نام اور ایک PIN درج کریں۔ یہ سیٹ اپ صرف ایک بار ہوگا — اس کے بعد
        PIN کے بغیر کوئی اندر نہیں آ سکے گا۔
      </p>
      <form onSubmit={submit} className="bg-white rounded-xl border p-5 space-y-4">
        <label className="block">
          <span className="block mb-1 font-semibold">مدرسے کا نام</span>
          <input
            value={madrasaName}
            onChange={(e) => setMadrasaName(e.target.value)}
            required
            className="w-full border rounded-lg px-3 py-2"
            placeholder="جامعہ قاسم العلوم"
          />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold">مہتمم کا نام</span>
          <input
            value={muhtamimName}
            onChange={(e) => setMuhtamimName(e.target.value)}
            required
            className="w-full border rounded-lg px-3 py-2"
          />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold">شہر (اختیاری)</span>
          <input
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full border rounded-lg px-3 py-2"
            placeholder="ملتان"
          />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold">PIN (4–6 ہندسے)</span>
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            required
            inputMode="numeric"
            type="password"
            autoComplete="new-password"
            className="w-full border rounded-lg px-3 py-2 tracking-widest"
            placeholder="••••"
          />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold">PIN دوبارہ لکھیں</span>
          <input
            value={pin2}
            onChange={(e) => setPin2(e.target.value.replace(/\D/g, "").slice(0, 6))}
            required
            inputMode="numeric"
            type="password"
            autoComplete="new-password"
            className="w-full border rounded-lg px-3 py-2 tracking-widest"
            placeholder="••••"
          />
        </label>
        {error && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50"
        >
          {busy ? "سیٹ اپ ہو رہا ہے…" : "سیٹ اپ مکمل کریں"}
        </button>
      </form>
    </main>
  );
}
