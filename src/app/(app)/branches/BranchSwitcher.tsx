"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

interface BranchOption {
  id: number;
  name: string;
}

/**
 * Branch switcher — switches the active branch (cookie + server refresh).
 * Ustad cannot switch (disabled); every other role may. Shows a loading
 * state and a retry-able error instead of silently failing.
 */
export default function BranchSwitcher({
  branches,
  activeId,
  disabled,
}: {
  branches: BranchOption[];
  activeId: number;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function switchBranch(id: number) {
    if (id === activeId || busy) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/branches/active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branchId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "شاخ تبدیل نہیں ہوئی۔ دوبارہ کوشش کریں۔");
        return;
      }
      router.refresh();
    } catch {
      setError("انٹرنیٹ کا مسئلہ ہے۔ دوبارہ کوشش کریں۔");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <label htmlFor="branch-switcher" className="text-sm font-semibold whitespace-nowrap">
        شاخ:
      </label>
      <select
        id="branch-switcher"
        value={activeId}
        disabled={disabled || busy}
        onChange={(e) => switchBranch(Number(e.target.value))}
        className="border rounded-lg px-2 py-1.5 bg-white text-sm max-w-[220px]"
      >
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      {busy && <span className="text-sm text-stone-500">تبدیل ہو رہی ہے…</span>}
      {error && (
        <button
          type="button"
          onClick={() => setError("")}
          className="text-sm text-red-700 underline"
          title={error}
        >
          {error}
        </button>
      )}
    </div>
  );
}
