"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function DonorForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("عطیہ دہندہ کا نام ضروری ہے۔");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/donors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim() || undefined,
          address: address.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "عطیہ دہندہ محفوظ نہیں ہوا۔");
        return;
      }
      router.push(`/donors/${data.donor.id}`);
      router.refresh();
    } catch {
      setError("نیٹ ورک کا مسئلہ — دوبارہ کوشش کریں۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="bg-white rounded-xl border p-5 space-y-4">
      <label className="block">
        <span className="block mb-1 font-semibold">نام</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="عطیہ دہندہ کا نام" className="w-full border rounded-lg px-3 py-2" />
      </label>
      <label className="block">
        <span className="block mb-1 font-semibold">فون (واٹس ایپ)</span>
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value.replace(/[^0-9+ ]/g, ""))}
          inputMode="tel"
          placeholder="03xx-xxxxxxx"
          className="w-full border rounded-lg px-3 py-2"
        />
      </label>
      <label className="block">
        <span className="block mb-1 font-semibold">پتہ (اختیاری)</span>
        <input value={address} onChange={(e) => setAddress(e.target.value)} className="w-full border rounded-lg px-3 py-2" />
      </label>
      <label className="block">
        <span className="block mb-1 font-semibold">نوٹ (اختیاری)</span>
        <input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full border rounded-lg px-3 py-2" />
      </label>
      {error && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="w-full bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50"
      >
        {busy ? "محفوظ ہو رہا ہے…" : "محفوظ کریں"}
      </button>
    </form>
  );
}
