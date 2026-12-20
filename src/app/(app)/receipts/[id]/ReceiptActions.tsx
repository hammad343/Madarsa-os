"use client";

import { useState } from "react";

/** Receipt actions: print + one-tap WhatsApp share (records the tap, never auto-sends). */
export default function ReceiptActions({
  receiptId,
  waLink,
  alreadyShared,
}: {
  receiptId: number;
  waLink: string | null;
  alreadyShared: boolean;
}) {
  const [shared, setShared] = useState(alreadyShared);
  const [error, setError] = useState("");

  async function markShared() {
    try {
      await fetch(`/api/receipts/${receiptId}/share`, { method: "POST" });
      setShared(true);
    } catch {
      setError("شیئر کا ریکارڈ محفوظ نہیں ہوا — رسید پھر بھی شیئر ہو گئی ہو گی۔");
    }
  }

  return (
    <div className="no-print bg-white rounded-xl border p-5 space-y-3">
      <div className="flex gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => window.print()}
          className="bg-stone-800 text-white px-4 py-2 rounded-lg font-bold hover:bg-stone-700"
        >
          پرنٹ کریں
        </button>
        {waLink ? (
          <a
            href={waLink}
            target="_blank"
            rel="noreferrer"
            onClick={markShared}
            className="bg-green-700 text-white px-4 py-2 rounded-lg font-bold hover:bg-green-800"
          >
            واٹس ایپ پر شیئر کریں
          </a>
        ) : (
          <span className="text-sm text-stone-500 self-center">
            عطیہ دہندہ کا فون نمبر درج نہیں — واٹس ایپ شیئر کے لیے ڈونر کا نمبر شامل کریں۔
          </span>
        )}
      </div>
      {shared && <p className="text-sm text-green-700">یہ رسید واٹس ایپ پر شیئر کی جا چکی ہے۔</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <p className="text-sm text-stone-500">
        شیئر کرنے پر واٹس ایپ کھل جائے گا اور پیغام تیار ملے گا — آپ کو خود Send کرنا ہوتا ہے۔ ایپ خود پیغام نہیں بھیجتی۔
      </p>
    </div>
  );
}
