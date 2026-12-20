/**
 * Payroll client forms: add a staff member. Loading state + Urdu errors +
 * retry — never a white screen.
 */
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorBox } from "../ui";

const ROLES = [
  { value: "ustad", label: "استاد" },
  { value: "nazim", label: "ناظم" },
  { value: "accountant", label: "اکاؤنٹنٹ" },
  { value: "other", label: "دیگر" },
];

export function AddStaffForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("ustad");
  const [salaryRs, setSalaryRs] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("نام ضروری ہے۔");
      return;
    }
    const salary = Number(salaryRs);
    if (!Number.isFinite(salary) || salary < 0) {
      setError("تنخواہ درست درج کریں۔");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), role, salaryRs: salary, phone: phone.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "محفوظ نہیں ہوا۔");
      setName("");
      setSalaryRs("");
      setPhone("");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "محفوظ نہیں ہوا۔");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-600"
      >
        + نیا عملہ شامل کریں
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="bg-white rounded-xl border p-5 mt-4 space-y-3">
      <h2 className="text-lg font-bold">نیا عملہ</h2>
      {error && <ErrorBox error={error} onRetry={() => setError("")} />}
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="text-sm text-stone-600">نام *</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full border rounded-lg px-3 py-2 mt-1"
            placeholder="نام"
          />
        </label>
        <label className="block">
          <span className="text-sm text-stone-600">عہدہ</span>
          <select value={role} onChange={(e) => setRole(e.target.value)} className="w-full border rounded-lg px-3 py-2 mt-1 bg-white">
            {ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm text-stone-600">ماہانہ تنخواہ (روپے) *</span>
          <input
            value={salaryRs}
            onChange={(e) => setSalaryRs(e.target.value)}
            inputMode="numeric"
            className="w-full border rounded-lg px-3 py-2 mt-1"
            placeholder="30000"
          />
        </label>
        <label className="block">
          <span className="text-sm text-stone-600">فون</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            className="w-full border rounded-lg px-3 py-2 mt-1"
            placeholder="03XX-XXXXXXX"
          />
        </label>
      </div>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-600 disabled:opacity-50"
        >
          {busy ? "محفوظ ہو رہا ہے…" : "محفوظ کریں"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-lg border">
          منسوخ
        </button>
      </div>
    </form>
  );
}
