"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface Bill {
  id: number;
  studentId: number;
  studentName: string;
  feeHeadName: string;
  month: number;
  year: number;
  amountPaisa: number;
  waiverAmountPaisa: number;
  paidPaisa: number;
  duePaisa: number;
  status: "unpaid" | "partial" | "paid" | "waived";
  dueDate: string | null;
  zakatWaiver: boolean;
}

interface Defaulter {
  studentId: number;
  studentName: string;
  guardianPhone: string | null;
  totalDuePaisa: number;
  unpaidBills: number;
  oldestDueDate: string | null;
}

interface Summary {
  billedPaisa: number;
  paidPaisa: number;
  waivedPaisa: number;
  duePaisa: number;
  bills: number;
}

const MONTHS_UR = ["جنوری", "فروری", "مارچ", "اپریل", "مئی", "جون", "جولائی", "اگست", "ستمبر", "اکتوبر", "نومبر", "دسمبر"];
const STATUS_UR: Record<string, string> = { unpaid: "بقایا", partial: "جزوی", paid: "ادا", waived: "معاف (زکوٰۃ)" };

function rs(paisa: number): string {
  return `Rs ${Math.floor(paisa / 100).toLocaleString("en-PK")}`;
}

/** Fees page: monthly bills, generate, pay (GEN receipt + ledger), zakat waiver, defaulters. */
export default function FeesPage() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [bills, setBills] = useState<Bill[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [defaulters, setDefaulters] = useState<Defaulter[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [payBill, setPayBill] = useState<Bill | null>(null);
  const [waiveBill, setWaiveBill] = useState<Bill | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setForbidden(false);
    try {
      const [bRes, dRes] = await Promise.all([
        fetch(`/api/fees/bills?month=${month}&year=${year}`),
        fetch("/api/fees/defaulters"),
      ]);
      const bData = await bRes.json().catch(() => ({}));
      const dData = await dRes.json().catch(() => ({}));
      if (bRes.status === 403) {
        setForbidden(true);
        setBills([]);
        setDefaulters([]);
        return;
      }
      if (!bRes.ok) throw new Error(bData.error ?? "بل لوڈ نہیں ہوئے۔");
      setBills(bData.bills ?? []);
      setSummary(bData.summary ?? null);
      setDefaulters(dData.defaulters ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "بل لوڈ نہیں ہوئے۔");
    } finally {
      setLoading(false);
    }
  }, [month, year]);

  useEffect(() => {
    load();
  }, [load]);

  async function generate() {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/fees/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, year }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "بل نہیں بنے۔");
      setNotice(`${data.result.created} نئے بل بنے، ${data.result.skipped} پہلے سے موجود تھے۔`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "بل نہیں بنے۔");
    } finally {
      setBusy(false);
    }
  }

  async function submitPay(e: React.FormEvent) {
    e.preventDefault();
    if (!payBill) return;
    setFormError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/fees/bills/${payBill.id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountRs: Number(amount), method }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "ادائیگی محفوظ نہیں ہوئی۔");
      setNotice(`ادائیگی محفوظ — رسید ${data.result.receiptSerial} جاری ہوئی۔`);
      setPayBill(null);
      setAmount("");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "ادائیگی محفوظ نہیں ہوئی۔");
    } finally {
      setBusy(false);
    }
  }

  async function submitWaive(e: React.FormEvent) {
    e.preventDefault();
    if (!waiveBill) return;
    setFormError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/fees/bills/${waiveBill.id}/waive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountRs: Number(amount), reason: "زکوٰۃ سے فیس چھوٹ" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "چھوٹ نہیں لگی۔");
      setNotice(`زکوٰۃ چھوٹ لگ گئی — زکوٰۃ بیلنس اب ${rs(data.result.zakatBalancePaisa)} ہے۔`);
      setWaiveBill(null);
      setAmount("");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "چھوٹ نہیں لگی۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="max-w-3xl mx-auto p-6">
      <header className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-3xl font-bold">فیس</h1>
          <p className="text-stone-600 mt-1">ماہانہ بل، ادائیگی، زکوٰۃ چھوٹ اور نادہندگان۔</p>
        </div>
        <Link href="/" className="text-teal-700 font-semibold">← ڈیش بورڈ</Link>
      </header>

      <nav className="flex gap-4 mb-4 text-teal-700 font-semibold">
        <Link href="/students">طلبہ</Link>
        <Link href="/attendance">حاضری</Link>
        <Link href="/fees/heads">فیس ہیڈز</Link>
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
      {notice && <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 mb-4">{notice}</p>}

      {!forbidden && !loading && !error && (
        <>
          <div className="bg-white rounded-xl border p-4 mb-4 flex flex-wrap gap-3 items-end">
            <label>
              <span className="block mb-1 font-semibold">مہینہ</span>
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="border rounded-lg px-3 py-2 bg-white">
                {MONTHS_UR.map((m, i) => (
                  <option key={i + 1} value={i + 1}>{m}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="block mb-1 font-semibold">سال</span>
              <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-24 border rounded-lg px-3 py-2" />
            </label>
            <button onClick={generate} disabled={busy} className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50">
              {busy ? "بن رہے ہیں…" : "اس مہینے کے بل بنائیں"}
            </button>
          </div>

          {summary && (
            <div className="grid grid-cols-4 gap-3 mb-4 text-center">
              <div className="bg-white rounded-xl border p-3"><p className="text-xl font-bold">{summary.bills}</p><p className="text-stone-600 text-sm">بل</p></div>
              <div className="bg-white rounded-xl border p-3"><p className="text-xl font-bold">{rs(summary.billedPaisa)}</p><p className="text-stone-600 text-sm">کل بل</p></div>
              <div className="bg-white rounded-xl border p-3"><p className="text-xl font-bold">{rs(summary.paidPaisa)}</p><p className="text-stone-600 text-sm">وصول</p></div>
              <div className="bg-white rounded-xl border p-3"><p className="text-xl font-bold">{rs(summary.duePaisa)}</p><p className="text-stone-600 text-sm">بقایا</p></div>
            </div>
          )}

          {bills.length === 0 && <p className="bg-white rounded-xl border p-5 text-stone-600 mb-4">اس مہینے کوئی بل نہیں — اوپر سے بل بنائیں۔</p>}
          {bills.length > 0 && (
            <ul className="space-y-3 mb-6">
              {bills.map((b) => (
                <li key={b.id} className="bg-white rounded-xl border p-4">
                  <div className="flex justify-between">
                    <Link href={`/students/${b.studentId}`} className="font-bold text-teal-700">{b.studentName}</Link>
                    <span className="text-sm bg-stone-100 px-2 py-1 rounded-full font-bold">{STATUS_UR[b.status] ?? b.status}</span>
                  </div>
                  <p className="text-stone-600 mt-1">
                    {b.feeHeadName} · بل {rs(b.amountPaisa)}
                    {b.waiverAmountPaisa > 0 ? ` · چھوٹ ${rs(b.waiverAmountPaisa)}` : ""}
                    {b.paidPaisa > 0 ? ` · ادا ${rs(b.paidPaisa)}` : ""} · <span className="font-bold text-stone-800">بقایا {rs(b.duePaisa)}</span>
                  </p>
                  {b.duePaisa > 0 && (
                    <div className="flex gap-2 mt-2">
                      <button onClick={() => { setPayBill(b); setWaiveBill(null); setAmount(String(Math.floor(b.duePaisa / 100))); setFormError(""); }} className="bg-teal-700 text-white px-3 py-1.5 rounded-lg font-bold text-sm">ادائیگی لیں</button>
                      <button onClick={() => { setWaiveBill(b); setPayBill(null); setAmount(String(Math.floor(b.duePaisa / 100))); setFormError(""); }} className="bg-emerald-700 text-white px-3 py-1.5 rounded-lg font-bold text-sm">زکوٰۃ چھوٹ</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {(payBill || waiveBill) && (
            <form onSubmit={payBill ? submitPay : submitWaive} className="bg-white rounded-xl border p-5 mb-6 space-y-4">
              <h2 className="text-xl font-bold">
                {payBill ? `ادائیگی — ${payBill.studentName} (${payBill.feeHeadName})` : `زکوٰۃ چھوٹ — ${waiveBill?.studentName} (${waiveBill?.feeHeadName})`}
              </h2>
              <p className="text-stone-600">بقایا: {rs((payBill ?? waiveBill)?.duePaisa ?? 0)}</p>
              <label className="block">
                <span className="block mb-1 font-semibold">رقم (روپے)</span>
                <input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} required className="w-full border rounded-lg px-3 py-2" />
              </label>
              {payBill && (
                <label className="block">
                  <span className="block mb-1 font-semibold">طریقہ</span>
                  <select value={method} onChange={(e) => setMethod(e.target.value)} className="w-full border rounded-lg px-3 py-2 bg-white">
                    <option value="cash">نقد</option>
                    <option value="jazzcash">جیز کیش</option>
                    <option value="easypaisa">ایزی پیسہ</option>
                    <option value="bank">بینک</option>
                  </select>
                </label>
              )}
              {waiveBill && <p className="text-sm text-stone-600">زکوٰۃ چھوٹ صرف مستحق طالب علم کو مل سکتی ہے — رقم زکوٰۃ بیلنس سے کم ہوگی۔</p>}
              {formError && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{formError}</p>}
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="flex-1 bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50">
                  {busy ? "محفوظ ہو رہا ہے…" : payBill ? "ادائیگی محفوظ کریں" : "چھوٹ لگائیں"}
                </button>
                <button type="button" onClick={() => { setPayBill(null); setWaiveBill(null); }} className="px-4 py-2.5 rounded-lg border font-bold">منسوخ</button>
              </div>
            </form>
          )}

          <section className="bg-white rounded-xl border p-5">
            <h2 className="text-xl font-bold mb-3">نادہندگان (بقایا جات)</h2>
            {defaulters.length === 0 && <p className="text-stone-600">کوئی نادہندہ نہیں — سب بل ادا ہیں۔</p>}
            <ul className="space-y-2">
              {defaulters.map((d) => (
                <li key={d.studentId} className="border rounded-lg px-3 py-2 flex justify-between">
                  <Link href={`/students/${d.studentId}`} className="font-bold text-teal-700">{d.studentName}</Link>
                  <span>
                    {rs(d.totalDuePaisa)} · {d.unpaidBills} بل
                    {d.oldestDueDate ? ` · سب سے پرانا ${d.oldestDueDate}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
