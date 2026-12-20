"use client";

/**
 * Error boundary for the Money pages — never a white screen: shows the
 * real error, a retry button, and a way back to PIN login.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="bg-white rounded-xl border border-red-200 p-6" role="alert">
      <h1 className="text-xl font-bold text-red-800 mb-2">کچھ غلط ہوا</h1>
      <p className="text-stone-700 mb-1">{error.message || "صفحہ نہیں کھل سکا۔"}</p>
      <p className="text-sm text-stone-500 mb-4">اگر مسئلہ برقرار رہے تو دوبارہ لاگ ان کریں۔</p>
      <div className="flex gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => reset()}
          className="bg-teal-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-teal-800"
        >
          دوبارہ کوشش کریں
        </button>
        <a href="/login" className="bg-stone-200 px-4 py-2 rounded-lg font-bold hover:bg-stone-300">
          PIN سے دوبارہ لاگ ان کریں
        </a>
      </div>
    </div>
  );
}
