"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { masjidReceiptWhatsAppText, waMeLink } from "@/lib/madrasa-helpers";
import { formatRs } from "@/lib/format";

interface FundBalance {
  fundId: number;
  code: string;
  nameUr: string;
  closingPaisa: number;
}

async function postJson(url: string, body: Record<string, unknown>) {
  const res = await fetch(url, {
    method: "POST",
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

/** New MSJ receipt. On success shows the one-tap wa.me share link. */
export function ReceiptForm({ funds, madrasaName }: { funds: FundBalance[]; madrasaName: string }) {
  const router = useRouter();
  const s = useFormState();
  const [fundCode, setFundCode] = useState("masjid_umoomi");
  const [donorName, setDonorName] = useState("");
  const [donorPhone, setDonorPhone] = useState("");
  const [amountRs, setAmountRs] = useState("");
  const [share, setShare] = useState<{ serial: string; link: string | null } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    s.setError("");
    s.setOk("");
    setShare(null);
    const amount = Number(amountRs);
    if (!Number.isFinite(amount) || amount <= 0) {
      s.setError("رقم صفر سے زیادہ ہونی چاہیے۔");
      return;
    }
    s.setBusy(true);
    try {
      const data = await postJson("/api/masjid/receipts", { fundCode, donorName, donorPhone, amountRs: amount });
      const fund = funds.find((f) => f.code === fundCode);
      const text = masjidReceiptWhatsAppText({
        madrasaName,
        serial: data.serial,
        donorName: donorName.trim() || "محترم",
        fundNameUr: fund?.nameUr ?? fundCode,
        amountRs: amount,
        date: new Date().toISOString().slice(0, 10),
      });
      setShare({ serial: data.serial, link: waMeLink(donorPhone, text) });
      s.setOk(`رسید ${data.serial} بن گئی۔`);
      setAmountRs("");
      router.refresh();
    } catch (err) {
      s.setError(err instanceof Error ? err.message : "کچھ غلط ہوا۔");
    } finally {
      s.setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 border rounded-lg p-4 bg-stone-50">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">فنڈ</span>
          <select value={fundCode} onChange={(e) => setFundCode(e.target.value)} className={inputCls}>
            {funds.map((f) => (
              <option key={f.code} value={f.code}>
                {f.nameUr} ({formatRs(f.closingPaisa)})
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">رقم (Rs)</span>
          <input type="number" min="1" inputMode="numeric" value={amountRs} onChange={(e) => setAmountRs(e.target.value)} required className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">دینے والے کا نام</span>
          <input type="text" value={donorName} onChange={(e) => setDonorName(e.target.value)} className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">فون (واٹس ایپ)</span>
          <input type="tel" dir="ltr" value={donorPhone} onChange={(e) => setDonorPhone(e.target.value)} className={inputCls} placeholder="03xx-xxxxxxx" />
        </label>
      </div>
      <FormMessage error={s.error} ok={s.ok} />
      {share && (
        <p role="status" className="text-sm">
          {share.link ? (
            <>
              <a href={share.link} target="_blank" rel="noreferrer" className="text-teal-800 underline font-semibold">
                رسید {share.serial} واٹس ایپ پر شیئر کریں ↗
              </a>{" "}
              (ایپ خود نہیں بھیجتی — آپ ٹیپ کر کے خود بھیجیں گے۔)
            </>
          ) : (
            <>رسید {share.serial} بن گئی — فون نمبر نہیں دیا گیا، اس لیے واٹس ایپ لنک نہیں بنا۔</>
          )}
        </p>
      )}
      <button type="submit" disabled={s.busy} className={btnCls}>
        {s.busy ? "بن رہی ہے…" : "رسید بنائیں"}
      </button>
    </form>
  );
}

/** New masjid expense. Tameer + bijli and zakat are rejected server-side. */
export function ExpenseForm({ funds }: { funds: FundBalance[] }) {
  const router = useRouter();
  const s = useFormState();
  const [fundCode, setFundCode] = useState("masjid_umoomi");
  const [category, setCategory] = useState("bijli");
  const [amountRs, setAmountRs] = useState("");
  const [description, setDescription] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    s.setError("");
    s.setOk("");
    const amount = Number(amountRs);
    if (!Number.isFinite(amount) || amount <= 0) {
      s.setError("رقم صفر سے زیادہ ہونی چاہیے۔");
      return;
    }
    s.setBusy(true);
    try {
      await postJson("/api/masjid/expenses", { fundCode, category, amountRs: amount, description });
      s.setOk("خرچ درج ہو گیا۔");
      setAmountRs("");
      setDescription("");
      router.refresh();
    } catch (err) {
      s.setError(err instanceof Error ? err.message : "کچھ غلط ہوا۔");
    } finally {
      s.setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 border rounded-lg p-4 bg-stone-50">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">فنڈ</span>
          <select value={fundCode} onChange={(e) => setFundCode(e.target.value)} className={inputCls}>
            {funds.map((f) => (
              <option key={f.code} value={f.code}>
                {f.nameUr} ({formatRs(f.closingPaisa)})
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">مد</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
            <option value="bijli">بجلی</option>
            <option value="pani">پانی</option>
            <option value="safai">صفائی</option>
            <option value="maintenance">مرمت</option>
            <option value="construction">تعمیر</option>
            <option value="other">دیگر</option>
          </select>
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">رقم (Rs)</span>
          <input type="number" min="1" inputMode="numeric" value={amountRs} onChange={(e) => setAmountRs(e.target.value)} required className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">تفصیل</span>
          <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} />
        </label>
      </div>
      <FormMessage error={s.error} ok={s.ok} />
      <button type="submit" disabled={s.busy} className={btnCls}>
        {s.busy ? "درج ہو رہا ہے…" : "خرچ درج کریں"}
      </button>
    </form>
  );
}

/** Add a masjid staff member (Imam / Muazzin / Khadim). */
export function StaffForm() {
  const router = useRouter();
  const s = useFormState();
  const [name, setName] = useState("");
  const [role, setRole] = useState("imam");
  const [salaryRs, setSalaryRs] = useState("");
  const [phone, setPhone] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    s.setError("");
    s.setOk("");
    if (!name.trim()) {
      s.setError("نام درج کرنا ضروری ہے۔");
      return;
    }
    const salary = Number(salaryRs);
    if (!Number.isFinite(salary) || salary < 0) {
      s.setError("تنخواہ درست درج کریں۔");
      return;
    }
    s.setBusy(true);
    try {
      await postJson("/api/masjid/staff", { name, role, salaryRs: salary, phone });
      s.setOk("عملہ شامل ہو گیا۔");
      setName("");
      setSalaryRs("");
      setPhone("");
      router.refresh();
    } catch (err) {
      s.setError(err instanceof Error ? err.message : "کچھ غلط ہوا۔");
    } finally {
      s.setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 border rounded-lg p-4 bg-stone-50">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">نام</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">عہدہ</span>
          <select value={role} onChange={(e) => setRole(e.target.value)} className={inputCls}>
            <option value="imam">امام</option>
            <option value="muazzin">موذن</option>
            <option value="khadim">خادم</option>
          </select>
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">ماہانہ تنخواہ (Rs)</span>
          <input type="number" min="0" inputMode="numeric" value={salaryRs} onChange={(e) => setSalaryRs(e.target.value)} required className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">فون</span>
          <input type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} />
        </label>
      </div>
      <FormMessage error={s.error} ok={s.ok} />
      <button type="submit" disabled={s.busy} className={btnCls}>
        {s.busy ? "شامل ہو رہا ہے…" : "عملہ شامل کریں"}
      </button>
    </form>
  );
}

/** Mark today's attendance for one masjid staff member. */
export function AttendanceForm({ staffId, staffName }: { staffId: number; staffName: string }) {
  const router = useRouter();
  const s = useFormState();
  const [status, setStatus] = useState("present");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    s.setError("");
    s.setOk("");
    s.setBusy(true);
    try {
      await postJson("/api/masjid/staff/attendance", { staffId, status });
      s.setOk("حاضری لگ گئی۔");
      router.refresh();
    } catch (err) {
      s.setError(err instanceof Error ? err.message : "کچھ غلط ہوا۔");
    } finally {
      s.setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <label className="block">
        <span className="block mb-1 font-semibold text-xs">آج کی حاضری — {staffName}</span>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="border rounded-lg px-2 py-1.5 bg-white text-sm">
          <option value="present">حاضر</option>
          <option value="absent">غیر حاضر</option>
          <option value="leave">چھٹی</option>
          <option value="half_day">آدھا دن</option>
        </select>
      </label>
      <button type="submit" disabled={s.busy} className="bg-stone-700 text-white px-3 py-1.5 rounded-lg text-sm hover:bg-stone-800 disabled:opacity-50">
        {s.busy ? "…" : "لگائیں"}
      </button>
      {s.error && <span className="text-red-700 text-sm">{s.error}</span>}
      {s.ok && <span className="text-green-800 text-sm">{s.ok}</span>}
    </form>
  );
}

/** Pay one month's salary for a masjid staff member (Masjid Umoomi only). */
export function SalaryForm({ staffId, staffName, baseSalaryRs }: { staffId: number; staffName: string; baseSalaryRs: number }) {
  const router = useRouter();
  const s = useFormState();
  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [attendanceDeductionRs, setAttendanceDeductionRs] = useState("");
  const [advanceDeductionRs, setAdvanceDeductionRs] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    s.setError("");
    s.setOk("");
    s.setBusy(true);
    try {
      const data = await postJson("/api/masjid/salary", {
        staffId,
        month: Number(month),
        year: Number(year),
        fundCode: "masjid_umoomi",
        attendanceDeductionRs: Number(attendanceDeductionRs) || 0,
        advanceDeductionRs: Number(advanceDeductionRs) || 0,
      });
      s.setOk(`تنخواہ ادا ہو گئی — خالص ${formatRs(data.netPayPaisa)} (مسجد عمومی فنڈ سے)۔`);
      setAttendanceDeductionRs("");
      setAdvanceDeductionRs("");
      router.refresh();
    } catch (err) {
      s.setError(err instanceof Error ? err.message : "کچھ غلط ہوا۔");
    } finally {
      s.setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2 border rounded-lg p-3 bg-stone-50">
      <p className="font-semibold text-sm">تنخواہ — {staffName} (بنیادی {formatRs(baseSalaryRs * 100)})</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <label className="block">
          <span className="block mb-1 text-xs font-semibold">مہینہ</span>
          <input type="number" min="1" max="12" value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 text-xs font-semibold">سال</span>
          <input type="number" value={year} onChange={(e) => setYear(e.target.value)} className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 text-xs font-semibold">غیر حاضری کٹوتی (Rs)</span>
          <input type="number" min="0" value={attendanceDeductionRs} onChange={(e) => setAttendanceDeductionRs(e.target.value)} className={inputCls} />
        </label>
        <label className="block">
          <span className="block mb-1 text-xs font-semibold">ایڈوانس کٹوتی (Rs)</span>
          <input type="number" min="0" value={advanceDeductionRs} onChange={(e) => setAdvanceDeductionRs(e.target.value)} className={inputCls} />
        </label>
      </div>
      <FormMessage error={s.error} ok={s.ok} />
      <button type="submit" disabled={s.busy} className={btnCls}>
        {s.busy ? "ادا ہو رہی ہے…" : "تنخواہ ادا کریں"}
      </button>
    </form>
  );
}

/** Edit namaz timings + Jumu'ah board (Muhtamim / Nazim only). */
export function TimingsForm({
  initial,
}: {
  initial: {
    fajr: string | null;
    zuhr: string | null;
    asr: string | null;
    maghrib: string | null;
    isha: string | null;
    jumuahTime: string | null;
    jumuahKhateeb: string | null;
  } | null;
}) {
  const router = useRouter();
  const s = useFormState();
  const val = (v: string | null | undefined) => (v ? v.slice(0, 5) : "");
  const [fajr, setFajr] = useState(val(initial?.fajr));
  const [zuhr, setZuhr] = useState(val(initial?.zuhr));
  const [asr, setAsr] = useState(val(initial?.asr));
  const [maghrib, setMaghrib] = useState(val(initial?.maghrib));
  const [isha, setIsha] = useState(val(initial?.isha));
  const [jumuahTime, setJumuahTime] = useState(val(initial?.jumuahTime));
  const [jumuahKhateeb, setJumuahKhateeb] = useState(initial?.jumuahKhateeb ?? "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    s.setError("");
    s.setOk("");
    s.setBusy(true);
    try {
      await postJson("/api/masjid/timings", { fajr, zuhr, asr, maghrib, isha, jumuahTime, jumuahKhateeb });
      s.setOk("اوقات محفوظ ہو گئے۔");
      router.refresh();
    } catch (err) {
      s.setError(err instanceof Error ? err.message : "کچھ غلط ہوا۔");
    } finally {
      s.setBusy(false);
    }
  }

  const timeField = (label: string, value: string, set: (v: string) => void) => (
    <label className="block">
      <span className="block mb-1 font-semibold text-sm">{label}</span>
      <input type="time" dir="ltr" value={value} onChange={(e) => set(e.target.value)} className={inputCls} />
    </label>
  );

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {timeField("فجر", fajr, setFajr)}
        {timeField("ظہر", zuhr, setZuhr)}
        {timeField("عصر", asr, setAsr)}
        {timeField("مغرب", maghrib, setMaghrib)}
        {timeField("عشاء", isha, setIsha)}
        {timeField("جمعہ", jumuahTime, setJumuahTime)}
      </div>
      <label className="block">
        <span className="block mb-1 font-semibold text-sm">جمعہ کے خطیب</span>
        <input type="text" value={jumuahKhateeb} onChange={(e) => setJumuahKhateeb(e.target.value)} className={inputCls} />
      </label>
      <FormMessage error={s.error} ok={s.ok} />
      <button type="submit" disabled={s.busy} className={btnCls}>
        {s.busy ? "محفوظ ہو رہا ہے…" : "اوقات محفوظ کریں"}
      </button>
    </form>
  );
}
