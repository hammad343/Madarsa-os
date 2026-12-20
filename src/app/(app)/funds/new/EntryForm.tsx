"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EXPENSE_PURPOSES } from "@/lib/fund-rules";
import { toHijriString } from "@/lib/madrasa-helpers";

export default function EntryForm({
  funds,
}: {
  funds: { id: number; nameUr: string; kind: string; isZakat: boolean }[];
}) {
  const router = useRouter();
  const [type, setType] = useState<"income" | "expense">("expense");
  const [fundId, setFundId] = useState(funds[0]?.id ? String(funds[0].id) : "");
  const [purpose, setPurpose] = useState("general");
  const [amountRs, setAmountRs] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  // Hijri auto-filled from today's date (editable) — spec: Hijri + Gregorian together.
  const [hijriDate, setHijriDate] = useState(() => toHijriString(new Date()));
  const [description, setDescription] = useState("");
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
      const res = await fetch("/api/funds/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fundId: Number(fundId),
          type,
          amountRs,
          purpose: type === "expense" ? purpose : undefined,
          description: description || undefined,
          date,
          hijriDate: hijriDate || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "انٹری محفوظ نہیں ہوئی۔");
        return;
      }
      router.push("/funds/ledger");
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
        <span className="block mb-1 font-semibold">فنڈ</span>
        <select
          value={fundId}
          onChange={(e) => setFundId(e.target.value)}
          required
          className="w-full border rounded-lg px-3 py-2 bg-white"
        >
          <optgroup label="مدرسہ فنڈز">
            {funds
              .filter((f) => f.kind === "madrasa")
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nameUr}
                  {f.isZakat ? " (زکوٰۃ — مقفل)" : ""}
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
        <span className="block mb-1 font-semibold">قسم</span>
        <select
          value={type}
          onChange={(e) => setType(e.target.value as "income" | "expense")}
          className="w-full border rounded-lg px-3 py-2 bg-white"
        >
          <option value="expense">خرچ</option>
          <option value="income">آمدنی</option>
        </select>
      </label>

      {type === "expense" && (
        <label className="block">
          <span className="block mb-1 font-semibold">خرچ کی مد</span>
          <select
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            className="w-full border rounded-lg px-3 py-2 bg-white"
          >
            {EXPENSE_PURPOSES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.labelUr}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="block">
        <span className="block mb-1 font-semibold">رقم (روپے)</span>
        <input
          value={amountRs}
          onChange={(e) => setAmountRs(e.target.value.replace(/[^0-9.]/g, ""))}
          required
          inputMode="decimal"
          placeholder="مثال: 5000"
          className="w-full border rounded-lg px-3 py-2"
        />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="block mb-1 font-semibold">تاریخ (عیسوی)</span>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
            className="w-full border rounded-lg px-3 py-2"
          />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold">ہجری تاریخ (اختیاری)</span>
          <input
            value={hijriDate}
            onChange={(e) => setHijriDate(e.target.value)}
            placeholder="مثال: 15 رجب 1447"
            className="w-full border rounded-lg px-3 py-2"
          />
        </label>
      </div>

      <label className="block">
        <span className="block mb-1 font-semibold">تفصیل (اختیاری)</span>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="کس مد میں خرچ / آمدنی ہوئی؟"
          className="w-full border rounded-lg px-3 py-2"
        />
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
