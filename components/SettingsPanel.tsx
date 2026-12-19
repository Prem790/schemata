"use client";

import { ArrowLeft, Check, KeyRound, Loader2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { authClient, authErrorMessage } from "@/lib/auth/client";
import type { SessionUser } from "@/lib/session";
import { Avatar } from "./Avatar";
import { GitHubMark, GoogleMark } from "./BrandMarks";
import { LegalLinks } from "./LegalPage";
import { Logo } from "./Logo";
import { ThemeToggle } from "./theme";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";

type Provider = "google" | "github";
const PROVIDER_NAME: Record<Provider, string> = { google: "Google", github: "GitHub" };

/** Settings for the signed-in person: name, sign-in methods, theme, and deleting the account. */
export function SettingsPanel({ user, providers, linkError }: { user: SessionUser; providers: Provider[]; linkError: string | null }) {
  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="Schemata home">
            <Logo size={24} />
            <span>Schemata</span>
          </Link>
          <Button asChild variant="ghost" size="sm">
            <Link href="/chat">
              <ArrowLeft /> Back to chats
            </Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <ProfileSection user={user} />
        <SignInSection providers={providers} linkError={linkError} />
        <Panel title="Theme" description="Light, dark, or follow your device.">
          <ThemeToggle />
        </Panel>
        <DeleteSection email={user.email} />
        <LegalLinks className="pt-2 text-muted-foreground" />
      </main>
    </div>
  );
}

function Panel({ title, description, children, danger }: { title: string; description?: string; children: React.ReactNode; danger?: boolean }) {
  return (
    <section className={`rounded-xl border bg-card p-5 sm:p-6 ${danger ? "border-destructive/40" : "border-border"}`} aria-labelledby={`s-${title}`}>
      <h2 id={`s-${title}`} className="font-medium">
        {title}
      </h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function ProfileSection({ user }: { user: SessionUser }) {
  const [saved, setSaved] = useState(user.name ?? "");
  const [name, setName] = useState(saved);
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();
  const changed = trimmed !== saved;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changed || !trimmed) return;
    setBusy(true);
    const { error } = await authClient.updateUser({ name: trimmed });
    setBusy(false);
    if (error) return void toast.error(authErrorMessage(error.code, error.status));
    setSaved(trimmed);
    setName(trimmed);
    toast.success("Name saved");
  };

  return (
    <Panel title="Profile">
      <div className="flex items-center gap-3">
        <Avatar name={saved || null} email={user.email} image={user.image} size={48} />
        <div className="min-w-0">
          <p className="truncate font-medium">{saved || user.email.split("@")[0]}</p>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        </div>
      </div>
      <form onSubmit={save} className="mt-5">
        <label htmlFor="name" className="text-sm font-medium">
          Name
        </label>
        <div className="mt-1.5 flex gap-2">
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" className="max-w-sm" />
          <Button type="submit" disabled={!changed || !trimmed || busy}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">Your email can't be changed here.</p>
      </form>
    </Panel>
  );
}

function SignInSection({ providers, linkError }: { providers: Provider[]; linkError: string | null }) {
  const [linked, setLinked] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState<Provider | null>(null);

  useEffect(() => {
    authClient.listAccounts().then(({ data }) => setLinked(new Set((data ?? []).map((a) => a.providerId))));
    if (linkError) {
      toast.error(authErrorMessage(linkError));
      // Drop ?error= so a reload doesn't show it again.
      window.history.replaceState(null, "", "/settings");
    }
  }, [linkError]);

  const connect = async (provider: Provider) => {
    setBusy(provider);
    const { error } = await authClient.linkSocial({ provider, callbackURL: "/settings", errorCallbackURL: "/settings" });
    if (error) {
      setBusy(null);
      toast.error(authErrorMessage(error.code, error.status));
    }
  };

  const rows: { id: string; label: string; icon: React.ReactNode; provider?: Provider }[] = [
    { id: "credential", label: "Email and password", icon: <KeyRound className="size-4" /> },
    ...providers.map((p) => ({ id: p, label: PROVIDER_NAME[p], icon: p === "google" ? <GoogleMark /> : <GitHubMark />, provider: p })),
  ];

  return (
    <Panel title="Sign-in methods" description="Ways you can sign in to this account. Google and GitHub connect when they use the same email.">
      <ul className="divide-y divide-border rounded-lg border border-border">
        {rows.map((r) => {
          const on = linked?.has(r.id);
          return (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3">
              <span className="flex size-5 items-center justify-center">{r.icon}</span>
              <span className="flex-1 text-sm">{r.label}</span>
              {linked === null ? (
                <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />
              ) : on ? (
                <span className="flex items-center gap-1 text-sm text-emerald-600 dark:text-emerald-500">
                  <Check className="size-4" /> Connected
                </span>
              ) : r.provider ? (
                <Button size="sm" variant="outline" onClick={() => connect(r.provider!)} disabled={busy !== null}>
                  {busy === r.provider && <Loader2 className="animate-spin" />} Connect
                </Button>
              ) : (
                <span className="text-sm text-muted-foreground">Not set</span>
              )}
            </li>
          );
        })}
      </ul>
      {linked && !linked.has("credential") && (
        <p className="mt-2 text-xs text-muted-foreground">To add a password, sign out and use “Forgot password?” on the sign-in page with this email.</p>
      )}
    </Panel>
  );
}

function DeleteSection({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matches) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/account", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmEmail: typed }),
    }).catch(() => null);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      setBusy(false);
      return setError(body?.error?.message ?? "Couldn't delete the account. Try again in a minute.");
    }
    window.location.assign("/");
  };

  return (
    <Panel title="Delete account" description="Deletes your account, every chat and diagram in it, and your share links. This happens at once and can't be undone." danger>
      <Button variant="destructive" onClick={() => setOpen(true)}>
        <Trash2 /> Delete account
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (busy) return;
          setOpen(o);
          setTyped("");
          setError(null);
        }}
      >
        <DialogContent>
          <form onSubmit={remove}>
            <DialogHeader>
              <DialogTitle>Delete your account?</DialogTitle>
              <DialogDescription>
                Everything goes, right away: your chats, diagrams, versions and share links. To confirm, type <span className="font-medium text-foreground">{email}</span>.
              </DialogDescription>
            </DialogHeader>
            <Input
              className="mt-4"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={email}
              aria-label="Your email, to confirm"
              autoComplete="off"
              autoFocus
            />
            {error && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter className="mt-5">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={!matches || busy}>
                {busy && <Loader2 className="animate-spin" />} Delete for good
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
