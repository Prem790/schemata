"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { LegalLinks } from "./LegalPage";
import { Logo } from "./Logo";
import { useState } from "react";

export type SessionUser = { id: string; email: string; name: string | null };

/** First-visit card: a name and email keep a user's chats together. No password in this MVP. */
export function SignIn({ onSignedIn }: { onSignedIn: (user: SessionUser) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, name: name || undefined }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message ?? "Could not sign in.");
      onSignedIn(data.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const input =
    "w-full rounded-lg border border-zinc-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-zinc-400 dark:border-zinc-700 dark:focus:border-zinc-500";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/70 p-4 backdrop-blur-sm dark:bg-zinc-950/70">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center gap-2.5">
          <Logo size={28} />
          <h2 className="text-lg font-semibold tracking-tight">Welcome to Schemata</h2>
        </div>
        <p className="mt-1 text-sm text-zinc-500">Your name and email keep your chats together. No password needed.</p>
        <div className="mt-5 space-y-3">
          <input className={input} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" aria-label="Name" />
          <input
            className={input}
            placeholder="Email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            aria-label="Email"
            autoFocus
          />
        </div>
        {error && <p className="mt-3 text-xs text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={busy || !email}
          className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <>Continue <ArrowRight size={15} /></>}
        </button>
        <LegalLinks className="mt-4 text-center" />
      </form>
    </div>
  );
}
