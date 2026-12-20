"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** One-tap pledge status change (fulfilled / cancelled). */
export default function PledgeStatusButton({
  pledgeId,
  status,
  label,
}: {
  pledgeId: number;
  status: "fulfilled" | "cancelled";
  label: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function act() {
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/donors/pledges/${pledgeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "عمل ناکام ہوا۔");
        return;
      }
      router.refresh();
    } catch {
      setError("نیٹ ورک کا مسئلہ — دوبارہ کوشش کریں۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span>
      <button
        type="button"
        disabled={busy}
        onClick={act}
        className="bg-white border px-3 py-1.5 rounded-lg text-sm font-bold hover:bg-stone-50 disabled:opacity-50"
      >
        {label}
      </button>
      {error && <span className="text-red-700 text-sm mr-2">{error}</span>}
    </span>
  );
}
