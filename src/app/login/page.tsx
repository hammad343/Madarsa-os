"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

interface LoginUser {
  id: number;
  name: string;
  role: string;
}

/** PIN login — pick your name, enter your PIN. 5 wrong PINs = 15-minute lockout. */
export default function LoginPage() {
  const router = useRouter();
  const [users, setUsers] = useState<LoginUser[]>([]);
  const [userId, setUserId] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/auth/users")
      .then((r) => r.json())
      .then((d) => setUsers(d.users ?? []))
      .catch(() => setUsers([]));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!userId) {
      setError("پہلے اپنا نام چنیں۔");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: Number(userId), pin }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "لاگ ان ناکام ہوا۔");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  const roleUr: Record<string, string> = {
    muhtamim: "مہتمم",
    nazim: "ناظم",
    ustad: "استاد",
    accountant: "اکاؤنٹنٹ",
  };

  return (
    <main className="max-w-md mx-auto p-6">
      <h1 className="text-3xl font-bold mb-2">لاگ ان</h1>
      <p className="text-stone-600 mb-6">اپنا نام چنیں اور PIN درج کریں۔</p>
      <form onSubmit={submit} className="bg-white rounded-xl border p-5 space-y-4">
        <label className="block">
          <span className="block mb-1 font-semibold">نام</span>
          <select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            required
            className="w-full border rounded-lg px-3 py-2 bg-white"
          >
            <option value="">— چنیں —</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({roleUr[u.role] ?? u.role})
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="block mb-1 font-semibold">PIN</span>
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            required
            inputMode="numeric"
            type="password"
            autoComplete="current-password"
            className="w-full border rounded-lg px-3 py-2 tracking-widest"
            placeholder="••••"
          />
        </label>
        {error && <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full bg-teal-700 text-white py-2.5 rounded-lg font-bold hover:bg-teal-800 disabled:opacity-50"
        >
          {busy ? "چیک ہو رہا ہے…" : "لاگ ان"}
        </button>
        <p className="text-sm text-stone-500">5 غلط PIN پر 15 منٹ کی پابندی لگ جائے گی۔</p>
      </form>
    </main>
  );
}
