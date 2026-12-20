"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function PledgeForm({
  donorId,
  funds,
}: {
  donorId: number;
  funds: { id: number; nameUr: string; kind: string }[];
}) {
  const router = useRouter();
  const [fundId, setFundId] = useState(funds[0]?.id ? String(funds[0].id) : "");
  const [amountRs, setAmountRs] = useState("");
  const [frequency, setFrequency] = useState<"monthly" | "one_time">("monthly");
  const [dueDay, setDueDay] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!fundId || !amountRs) {
      setError("فنڈ اور رقم دونوں ضروری ہیں۔");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/donors/${donorId}/pledges`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fundId: Number(fundId),
          amountRs,
          frequency,
          dueDay: dueDay ? Number(dueDay) : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "وعدہ محفوظ نہیں ہوا۔");
        return;
      }
      setAmountRs("");
      setDueDay("");
      router.refresh();
    } catch {
      setError("نیٹ ورک کا مسئلہ — دوبارہ کوشش کریں۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="border-t pt-4 space-y-3">
      <h3 className="font-bold">نیا وعدہ شامل کریں</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="block mb-1 text-sm font-semibold">فنڈ</span>
          <select value={fundId} onChange={(e) => setFundId(e.target.value)} required className="w-full border rounded-lg px-3 py-2 bg-white">
            <optgroup label="مدرسہ فنڈز">
              {funds
                .filter((f) => f.kind === "madrasa")
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nameUr}
                  </option>
                ))}
            </optgroup>
            <optgroup label="مسجد فنڈز">
              {funds
                .filter((f) => f.kind === "masjid")
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nameUr}
                  </option>
                ))}
            </optgroup>
          </select>
        </label>
        <label className="block">
          <span className="block mb-1 text-sm font-semibold">رقم (روپے)</span>
          <input
            value={amountRs}
            onChange={(e) => setAmountRs(e.target.value.replace(/[^0-9.]/g, ""))}
            required
            inputMode="decimal"
            placeholder="مثال: 5000"
            className="w-full border rounded-lg px-3 py-2"
          />
        </label>
        <label className="block">
          <span className="block mb-1 text-sm font-semibold">نوعیت</span>
          <select
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as "monthly" | "one_time")}
            className="w-full border rounded-lg px-3 py-2 bg-white"
          >
            <option value="monthly">ماہانہ</option>
            <option value="one_time">ایک دفعہ</option>
          </select>
        </label>
        {frequency === "monthly" && (
          <label className="block">
            <span className="block mb-1 text-sm font-semibold">مہینے کی تاریخ (اختیاری)</span>
            <input
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value.replace(/\D/g, "").slice(0, 2))}
              inputMode="numeric"
              placeholder="مثال: 5"
              className="w-full border rounded-lg px-3 py-2"
            />
          </label>
        )}
      </div>
      {error && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50"
      >
        {busy ? "محفوظ ہو رہا ہے…" : "وعدہ شامل کریں"}
      </button>
    </form>
  );
}
