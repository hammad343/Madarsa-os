"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatSerial, type ReceiptSeries } from "@/lib/fund-rules";
import { toHijriString } from "@/lib/madrasa-helpers";

export default function ReceiptForm({
  funds,
  donors,
}: {
  funds: { id: number; nameUr: string; kind: string; series: ReceiptSeries; nextNumber: number }[];
  donors: { id: number; name: string; phone: string | null }[];
}) {
  const router = useRouter();
  const [fundId, setFundId] = useState(funds[0]?.id ? String(funds[0].id) : "");
  const [donorId, setDonorId] = useState("");
  const [donorName, setDonorName] = useState("");
  const [donorPhone, setDonorPhone] = useState("");
  const [amountRs, setAmountRs] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [receivedDate, setReceivedDate] = useState(new Date().toISOString().slice(0, 10));
  // Hijri auto-filled from today's date (editable) — spec: Hijri + Gregorian together.
  const [hijriDate, setHijriDate] = useState(() => toHijriString(new Date()));
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const selectedFund = funds.find((f) => String(f.id) === fundId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!fundId || !amountRs) {
      setError("فنڈ اور رقم دونوں ضروری ہیں۔");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fundId: Number(fundId),
          donorId: donorName.trim() ? undefined : donorId ? Number(donorId) : undefined,
          donorName: donorName.trim() || undefined,
          donorPhone: donorPhone.trim() || undefined,
          amountRs,
          paymentMethod,
          receivedDate,
          hijriDate: hijriDate || undefined,
          remarks: remarks || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "رسید نہیں کٹی۔");
        return;
      }
      router.push(`/receipts/${data.receiptId}`);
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
        <select value={fundId} onChange={(e) => setFundId(e.target.value)} required className="w-full border rounded-lg px-3 py-2 bg-white">
          <optgroup label="مدرسہ فنڈز">
            {funds
              .filter((f) => f.kind === "madrasa")
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nameUr} — اگلی رسید {formatSerial(f.series, f.nextNumber)}
                </option>
              ))}
          </optgroup>
          <optgroup label="مسجد فنڈز">
            {funds
              .filter((f) => f.kind === "masjid")
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nameUr} — اگلی رسید {formatSerial(f.series, f.nextNumber)}
                </option>
              ))}
          </optgroup>
        </select>
      </label>

      <label className="block">
        <span className="block mb-1 font-semibold">عطیہ دہندہ (موجودہ)</span>
        <select
          value={donorId}
          onChange={(e) => {
            setDonorId(e.target.value);
            if (e.target.value) setDonorName("");
          }}
          className="w-full border rounded-lg px-3 py-2 bg-white"
        >
          <option value="">— نامعلوم / نقد عطیہ —</option>
          {donors.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
              {d.phone ? ` (${d.phone})` : ""}
            </option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="block mb-1 font-semibold">نیا عطیہ دہندہ کا نام</span>
          <input
            value={donorName}
            onChange={(e) => setDonorName(e.target.value)}
            placeholder="خالی چھوڑیں اگر اوپر سے چنا ہے"
            className="w-full border rounded-lg px-3 py-2"
          />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold">نئے عطیہ دہندہ کا فون</span>
          <input
            value={donorPhone}
            onChange={(e) => setDonorPhone(e.target.value.replace(/[^0-9+ ]/g, ""))}
            inputMode="tel"
            placeholder="03xx-xxxxxxx"
            className="w-full border rounded-lg px-3 py-2"
          />
        </label>
      </div>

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
          <span className="block mb-1 font-semibold">ادائیگی کا طریقہ</span>
          <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full border rounded-lg px-3 py-2 bg-white">
            <option value="cash">نقد</option>
            <option value="jazzcash">جاز کیش</option>
            <option value="easypaisa">ایزی پیسہ</option>
            <option value="bank">بینک</option>
          </select>
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold">تاریخ (عیسوی)</span>
          <input type="date" value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} required className="w-full border rounded-lg px-3 py-2" />
        </label>
      </div>

      <label className="block">
        <span className="block mb-1 font-semibold">ہجری تاریخ (اختیاری)</span>
        <input
          value={hijriDate}
          onChange={(e) => setHijriDate(e.target.value)}
          placeholder="مثال: 15 رجب 1447"
          className="w-full border rounded-lg px-3 py-2"
        />
      </label>

      <label className="block">
        <span className="block mb-1 font-semibold">نوٹ (اختیاری)</span>
        <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className="w-full border rounded-lg px-3 py-2" />
      </label>

      {selectedFund && (
        <p className="text-sm text-stone-600">
          اس رسید کا نمبر ہو گا: <span className="font-bold">{formatSerial(selectedFund.series, selectedFund.nextNumber)}</span>
        </p>
      )}

      {error && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="w-full bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50"
      >
        {busy ? "رسید کٹ رہی ہے…" : "رسید کاٹیں"}
      </button>
    </form>
  );
}
