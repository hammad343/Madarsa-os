"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function TransferForm({
  funds,
}: {
  funds: { id: number; nameUr: string; kind: string; isZakat: boolean }[];
}) {
  const router = useRouter();
  const madrasa = funds.filter((f) => f.kind === "madrasa");
  const [fromFundId, setFromFundId] = useState(madrasa[1]?.id ? String(madrasa[1].id) : "");
  const [toFundId, setToFundId] = useState(madrasa[4]?.id ? String(madrasa[4].id) : "");
  const [amountRs, setAmountRs] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!fromFundId || !toFundId || !amountRs) {
      setError("دونوں فنڈز اور رقم ضروری ہیں۔");
      return;
    }
    if (fromFundId === toFundId) {
      setError("ایک ہی فنڈ میں منتقلی نہیں ہو سکتی۔");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/funds/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromFundId: Number(fromFundId), toFundId: Number(toFundId), amountRs, description: description || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "منتقلی نہیں ہوئی۔");
        return;
      }
      if (data.status === "pending") {
        setNotice("منتقلی زیر التوا ہے — ناظم کی منظوری کے بعد رقم منتقل ہو گی۔");
        setTimeout(() => router.push("/funds"), 1200);
      } else {
        router.push("/funds");
        router.refresh();
      }
    } catch {
      setError("نیٹ ورک کا مسئلہ — دوبارہ کوشش کریں۔");
    } finally {
      setBusy(false);
    }
  }

  const fundOptions = (list: typeof funds) =>
    list.map((f) => (
      <option key={f.id} value={f.id}>
        {f.nameUr}
        {f.isZakat ? " (زکوٰۃ — منتقلی ممنوع)" : ""}
      </option>
    ));

  return (
    <form onSubmit={submit} className="bg-white rounded-xl border p-5 space-y-4">
      <label className="block">
        <span className="block mb-1 font-semibold">کس فنڈ سے</span>
        <select value={fromFundId} onChange={(e) => setFromFundId(e.target.value)} required className="w-full border rounded-lg px-3 py-2 bg-white">
          <optgroup label="مدرسہ فنڈز">{fundOptions(madrasa)}</optgroup>
          <optgroup label="مسجد فنڈز">{fundOptions(funds.filter((f) => f.kind === "masjid"))}</optgroup>
        </select>
      </label>
      <label className="block">
        <span className="block mb-1 font-semibold">کس فنڈ میں</span>
        <select value={toFundId} onChange={(e) => setToFundId(e.target.value)} required className="w-full border rounded-lg px-3 py-2 bg-white">
          <optgroup label="مدرسہ فنڈز">{fundOptions(madrasa)}</optgroup>
          <optgroup label="مسجد فنڈز">{fundOptions(funds.filter((f) => f.kind === "masjid"))}</optgroup>
        </select>
      </label>
      <label className="block">
        <span className="block mb-1 font-semibold">رقم (روپے)</span>
        <input
          value={amountRs}
          onChange={(e) => setAmountRs(e.target.value.replace(/[^0-9.]/g, ""))}
          required
          inputMode="decimal"
          placeholder="مثال: 10000"
          className="w-full border rounded-lg px-3 py-2"
        />
      </label>
      <label className="block">
        <span className="block mb-1 font-semibold">تفصیل (اختیاری)</span>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="منتقلی کی وجہ"
          className="w-full border rounded-lg px-3 py-2"
        />
      </label>
      {error && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      {notice && <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{notice}</p>}
      <button
        type="submit"
        disabled={busy}
        className="w-full bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50"
      >
        {busy ? "بھیجا جا رہا ہے…" : "منتقلی بھیجیں"}
      </button>
    </form>
  );
}
