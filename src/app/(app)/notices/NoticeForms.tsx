"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Post a notice (Muhtamim / Nazim only — enforced server-side too). */
export function NoticeForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState("all");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setOk("");
    if (!title.trim() || !body.trim()) {
      setError("عنوان اور متن دونوں ضروری ہیں۔");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/notices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, body, audience }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "نوٹس نہیں لگا۔ دوبارہ کوشش کریں۔");
      setOk("نوٹس لگ گیا — ڈیش بورڈ پر نظر آئے گا۔");
      setTitle("");
      setBody("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "کچھ غلط ہوا۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">عنوان</span>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} required className="w-full border rounded-lg px-3 py-2 bg-white" />
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold text-sm">سامعین</span>
          <select value={audience} onChange={(e) => setAudience(e.target.value)} className="w-full border rounded-lg px-3 py-2 bg-white">
            <option value="all">سب کے لیے</option>
            <option value="staff">عملے کے لیے</option>
            <option value="students">طلبہ کے لیے</option>
          </select>
        </label>
      </div>
      <label className="block">
        <span className="block mb-1 font-semibold text-sm">متن</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} required rows={3} className="w-full border rounded-lg px-3 py-2 bg-white" />
      </label>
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
      <button type="submit" disabled={busy} className="bg-teal-700 text-white px-4 py-2 rounded-lg hover:bg-teal-800 disabled:opacity-50">
        {busy ? "لگ رہا ہے…" : "نوٹس لگائیں"}
      </button>
    </form>
  );
}
