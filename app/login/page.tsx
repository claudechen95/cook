"use client";

import { useState } from "react";

export default function Login() {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "Couldn't sign in.");
      setBusy(false);
      return;
    }
    // Back to where they were headed, but only to a path on this site.
    const next = new URLSearchParams(window.location.search).get("next") ?? "/";
    window.location.href = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  }

  return (
    <main className="max-w-sm mx-auto px-4 pt-24">
      <h1 className="text-2xl font-bold">Recipes</h1>
      <p className="text-gray-500 text-sm mt-1">Enter your access token to continue.</p>
      <form onSubmit={submit} className="mt-6 space-y-3">
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Access token"
          autoComplete="current-password"
          className="w-full border border-gray-300 rounded-lg px-3 py-2"
        />
        {error && <p className="text-red-600 text-sm">{error}</p>}
        <button
          type="submit"
          disabled={busy || !token}
          className="w-full bg-black text-white rounded-lg py-2 disabled:opacity-40"
        >
          {busy ? "Checking…" : "Continue"}
        </button>
      </form>
    </main>
  );
}
