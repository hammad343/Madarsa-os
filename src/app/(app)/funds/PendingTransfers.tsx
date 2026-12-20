"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatRs } from "@/lib/format";
import type { PendingTransfer } from "@/lib/ledger";

/** Pending transfers awaiting Nazim approval — approve / cancel (Nazim or Muhtamim only). */
export default function PendingTransfers({
  pending,
  canApprove,
}: {
  pending: PendingTransfer[];
  canApprove: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  async function act(groupId: string, action: "approve" | "cancel") {
    setError("");
    setBusyId(groupId);
    try {
      const res = await fetch(`/api/funds/transfers/${encodeURIComponent(groupId)}/${action}`, {
        method: "POST",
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
      setBusyId("");
    }
  }

  return (
    <section className="bg-amber-50 border border-amber-200 rounded-xl p-5">
      <h2 className="text-lg font-bold mb-1">زیر التوا منتقلیاں — ناظم کی منظوری درکار ہے</h2>
      <p className="text-sm text-stone-600 mb-3">
        جب تک منظوری نہ ملے، یہ رقم کسی فنڈ سے نہیں نکلتی اور نہ کسی میں آتی ہے۔
      </p>
      {error && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-3">{error}</p>}
      <ul className="space-y-3">
        {pending.map((t) => (
          <li key={t.groupId} className="bg-white rounded-lg border p-3 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <p className="font-bold">
                {t.fromFundNameUr} سے {t.toFundNameUr} — {formatRs(t.amountPaisa)}
              </p>
              {t.description && <p className="text-sm text-stone-600">{t.description}</p>}
            </div>
            {canApprove ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busyId === t.groupId}
                  onClick={() => act(t.groupId, "approve")}
                  className="bg-teal-700 text-white px-3 py-1.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50"
                >
                  منظور کریں
                </button>
                <button
                  type="button"
                  disabled={busyId === t.groupId}
                  onClick={() => act(t.groupId, "cancel")}
                  className="bg-white border px-3 py-1.5 rounded-lg hover:bg-stone-50 disabled:opacity-50"
                >
                  منسوخ کریں
                </button>
              </div>
            ) : (
              <span className="text-sm text-stone-500">منظوری صرف ناظم دے سکتا ہے۔</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
