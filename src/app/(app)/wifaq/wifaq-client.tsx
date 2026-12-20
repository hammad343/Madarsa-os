/**
 * Wifaq client: create a form for a student (registration / exam), then
 * open it. Loading state + Urdu errors + retry.
 */
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorBox } from "../ui";
import { waMeLink, wifaqShareText, type WifaqSnapshot } from "@/lib/wifaq";

export function CreateFormButton({ studentId, studentName }: { studentId: number; studentName: string }) {
  const router = useRouter();
  const [formType, setFormType] = useState("registration");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function create() {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/wifaq", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId, formType }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "فارم نہیں بنا۔");
      router.push(`/wifaq/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فارم نہیں بنا۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <select
        value={formType}
        onChange={(e) => setFormType(e.target.value)}
        className="border rounded-lg px-2 py-1 bg-white text-sm"
        aria-label={`فارم کی قسم — ${studentName}`}
      >
        <option value="registration">داخلہ</option>
        <option value="exam">امتحان</option>
      </select>
      <button
        type="button"
        onClick={create}
        disabled={busy}
        className="bg-teal-700 text-white px-3 py-1 rounded-lg text-sm hover:bg-teal-600 disabled:opacity-50"
      >
        {busy ? "…" : "فارم بنائیں"}
      </button>
      {error && <span className="text-red-700 text-xs block w-full">{error}</span>}
    </span>
  );
}

export function SubmitFormButton({
  studentId,
  formType,
}: {
  studentId: number;
  formType: "registration" | "exam";
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/wifaq", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId, formType, submit: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "جمع نہیں ہوا۔");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "جمع نہیں ہوا۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span>
      <button
        type="button"
        onClick={submit}
        disabled={busy}
        className="bg-green-700 text-white px-4 py-2 rounded-lg hover:bg-green-600 disabled:opacity-50"
      >
        {busy ? "…" : "جمع شدہ قرار دیں"}
      </button>
      {error && <ErrorBox error={error} onRetry={() => setError("")} />}
    </span>
  );
}

/**
 * Share a Wifaq form: one-tap WhatsApp (wa.me — user sends it themselves,
 * no auto-send), copy the text, or download it as a .txt file.
 */
export function WifaqShare({
  madrasaName,
  snapshot,
}: {
  madrasaName: string;
  snapshot: WifaqSnapshot;
}) {
  const [copied, setCopied] = useState(false);
  const text = wifaqShareText(madrasaName, snapshot);
  const waLink = waMeLink(snapshot.guardianPhone, text);

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable (old webview) — fall back to selecting text.
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  function download() {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wifaq-${snapshot.formType}-${snapshot.studentId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-wrap gap-2 items-center">
      {waLink ? (
        <a
          href={waLink}
          target="_blank"
          rel="noreferrer"
          className="bg-green-700 text-white px-4 py-2 rounded-lg hover:bg-green-600"
        >
          واٹس ایپ پر شیئر کریں
        </a>
      ) : (
        <span className="text-sm text-stone-500">سرپرست کا فون نمبر نہیں ہے — واٹس ایپ شیئر دستیاب نہیں۔</span>
      )}
      <button type="button" onClick={copyText} className="bg-stone-800 text-white px-4 py-2 rounded-lg hover:bg-stone-700">
        {copied ? "کاپی ہو گیا ✓" : "متن کاپی کریں"}
      </button>
      <button type="button" onClick={download} className="px-4 py-2 rounded-lg border">
        ڈاؤن لوڈ کریں (.txt)
      </button>
    </div>
  );
}
