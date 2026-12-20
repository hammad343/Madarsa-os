/**
 * Staff-detail client actions: mark today's attendance, add an advance,
 * compute the month's payroll, and pay it (from Umoomi/Sadqa/Fitrana —
 * never zakat; the server rejects zakat→salary with an Urdu message).
 */
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatRs } from "@/lib/format";
import { ErrorBox } from "../../ui";

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="bg-stone-800 text-white px-4 py-2 rounded-lg text-sm hover:bg-stone-700"
    >
      پرنٹ کریں
    </button>
  );
}

interface PayrollRowLike {
  id: number;
  netPayPaisa: number;
  status: string;
}

export function StaffActions({
  staffId,
  month,
  year,
  payroll,
  openAdvancePaisa,
}: {
  staffId: number;
  month: number;
  year: number;
  payroll: PayrollRowLike | null;
  openAdvancePaisa: number;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attStatus, setAttStatus] = useState("present");
  const [advAmount, setAdvAmount] = useState("");
  const [advDate, setAdvDate] = useState(new Date().toISOString().slice(0, 10));
  const [advReason, setAdvReason] = useState("");
  const [payFund, setPayFund] = useState("umoomi");

  async function call(url: string, body: unknown, key: string) {
    setError("");
    setBusy(key);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "ناکام ہوا۔");
      router.refresh();
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : "ناکام ہوا۔");
      return null;
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="bg-white rounded-xl border p-5 mt-4 space-y-5">
      <h2 className="text-lg font-bold">کارروائی</h2>
      {error && <ErrorBox error={error} onRetry={() => setError("")} />}

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="border rounded-xl p-4">
          <h3 className="font-bold mb-2">حاضری لگائیں</h3>
          <div className="flex flex-wrap gap-2">
            <input
              type="date"
              value={attDate}
              onChange={(e) => setAttDate(e.target.value)}
              className="border rounded-lg px-3 py-2"
              aria-label="تاریخ"
            />
            <select
              value={attStatus}
              onChange={(e) => setAttStatus(e.target.value)}
              className="border rounded-lg px-3 py-2 bg-white"
              aria-label="حیثیت"
            >
              <option value="present">حاضر</option>
              <option value="absent">غیر حاضر</option>
              <option value="leave">چھٹی</option>
              <option value="half_day">آدھا دن</option>
            </select>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => call("/api/payroll/attendance", { staffId, date: attDate, status: attStatus }, "att")}
              className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-600 disabled:opacity-50"
            >
              {busy === "att" ? "محفوظ ہو رہا ہے…" : "محفوظ کریں"}
            </button>
          </div>
        </div>

        <div className="border rounded-xl p-4">
          <h3 className="font-bold mb-2">ایڈوانس دیں</h3>
          <div className="flex flex-wrap gap-2">
            <input
              value={advAmount}
              onChange={(e) => setAdvAmount(e.target.value)}
              inputMode="numeric"
              placeholder="رقم (روپے)"
              className="border rounded-lg px-3 py-2 w-32"
              aria-label="رقم"
            />
            <input
              type="date"
              value={advDate}
              onChange={(e) => setAdvDate(e.target.value)}
              className="border rounded-lg px-3 py-2"
              aria-label="تاریخ"
            />
            <input
              value={advReason}
              onChange={(e) => setAdvReason(e.target.value)}
              placeholder="وجہ (اختیاری)"
              className="border rounded-lg px-3 py-2 flex-1 min-w-32"
              aria-label="وجہ"
            />
            <button
              type="button"
              disabled={busy !== null}
              onClick={async () => {
                const amount = Number(advAmount);
                if (!Number.isFinite(amount) || amount <= 0) {
                  setError("ایڈوانس کی رقم درست درج کریں۔");
                  return;
                }
                const done = await call(
                  "/api/payroll/advances",
                  { staffId, amountRs: amount, date: advDate, reason: advReason || null },
                  "adv",
                );
                if (done) {
                  setAdvAmount("");
                  setAdvReason("");
                }
              }}
              className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-600 disabled:opacity-50"
            >
              {busy === "adv" ? "محفوظ ہو رہا ہے…" : "ایڈوانس دیں"}
            </button>
          </div>
        </div>
      </div>

      <div className="border rounded-xl p-4">
        <h3 className="font-bold mb-2">ماہانہ حساب اور ادائیگی</h3>
        <p className="text-sm text-stone-600 mb-3">
          کھلا ایڈوانس: {formatRs(openAdvancePaisa)} — حساب میں غیر حاضری کی کٹوتی اور کھلا ایڈوانس خود شامل ہو
          جاتا ہے۔
        </p>
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => call(`/api/payroll/${staffId}`, { action: "compute", month, year }, "compute")}
            className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-600 disabled:opacity-50"
          >
            {busy === "compute" ? "حساب ہو رہا ہے…" : "تنخواہ کا حساب کریں"}
          </button>
          {payroll && payroll.status !== "paid" && (
            <>
              <select
                value={payFund}
                onChange={(e) => setPayFund(e.target.value)}
                className="border rounded-lg px-3 py-2 bg-white"
                aria-label="فنڈ"
              >
                <option value="umoomi">عمومی فنڈ</option>
                <option value="sadqa">صدقہ فنڈ</option>
                <option value="fitrana">فطرانہ فنڈ</option>
              </select>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  call(`/api/payroll/${staffId}`, { action: "pay", payrollId: payroll.id, fundCode: payFund }, "pay")
                }
                className="bg-green-700 text-white px-4 py-2 rounded-lg hover:bg-green-600 disabled:opacity-50"
              >
                {busy === "pay" ? "ادا ہو رہا ہے…" : `ادا کریں — ${formatRs(payroll.netPayPaisa)}`}
              </button>
            </>
          )}
          {payroll?.status === "paid" && <span className="text-green-700 font-bold">ادا شدہ</span>}
        </div>
        <p className="text-xs text-stone-500 mt-2">
          تنخواہ زکوٰۃ یا تعمیر کے فنڈ سے نہیں دی جا سکتی — سرور خود اسے روک دیتا ہے۔
        </p>
      </div>
    </section>
  );
}
