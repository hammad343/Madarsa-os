"use client";

/** Small print button (client-only: window.print). */
export default function PrintButton({ label = "پرنٹ کریں" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="bg-stone-800 text-white px-4 py-2 rounded-lg font-bold hover:bg-stone-700"
    >
      {label}
    </button>
  );
}
