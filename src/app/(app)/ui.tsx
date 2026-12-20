/**
 * Shared small client components for the module D pages:
 * month/year picker (drives ?month=&year=), loading + error boxes
 * (never a white screen — errors show a message + a retry button).
 */
"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { MONTH_NAMES_UR } from "@/lib/format";

export function MonthPicker() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const now = new Date();
  const month = Number(searchParams.get("month") ?? now.getMonth() + 1);
  const year = Number(searchParams.get("year") ?? now.getFullYear());

  function go(nextMonth: number, nextYear: number) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("month", String(nextMonth));
    params.set("year", String(nextYear));
    router.push(`?${params.toString()}`);
  }

  const years = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1];

  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="مہینہ"
        value={month}
        onChange={(e) => go(Number(e.target.value), year)}
        className="border rounded-lg px-3 py-2 bg-white"
      >
        {MONTH_NAMES_UR.map((name, i) => (
          <option key={i + 1} value={i + 1}>
            {name}
          </option>
        ))}
      </select>
      <select
        aria-label="سال"
        value={year}
        onChange={(e) => go(month, Number(e.target.value))}
        className="border rounded-lg px-3 py-2 bg-white"
      >
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    </div>
  );
}

export function LoadingBox({ text }: { text?: string }) {
  return (
    <div className="bg-white rounded-xl border p-6 text-center text-stone-600" role="status">
      <div className="spinner mx-auto mb-3" aria-hidden="true" />
      <p>{text ?? "کھل رہا ہے…"}</p>
      <style jsx>{`
        .spinner {
          width: 32px;
          height: 32px;
          border: 3px solid rgba(15, 118, 110, 0.25);
          border-top-color: #0f766e;
          border-radius: 50%;
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }
      `}</style>
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-4" role="alert">
      <p className="font-bold mb-1">غلطی ہوئی</p>
      <p>{error}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 bg-red-700 text-white px-4 py-2 rounded-lg hover:bg-red-600"
        >
          دوبارہ کوشش کریں
        </button>
      )}
      <a href="/login" className="block mt-3 underline text-sm">
        PIN سے دوبارہ لاگ ان کریں
      </a>
    </div>
  );
}

/** Empty view for the Ustad role — no data, just the access note (spec §7). */
export function UstadEmpty({ title }: { title: string }) {
  return (
    <div className="bg-white rounded-xl border p-6 text-center">
      <h1 className="text-2xl font-bold mb-2">{title}</h1>
      <p className="text-stone-600">آپ کو اس حصے کی اجازت نہیں ہے۔</p>
    </div>
  );
}
