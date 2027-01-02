"use client";

import { Check, KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { authClient, authErrorMessage } from "@/lib/auth/client";
import { MAX_NAME_LENGTH } from "@/lib/auth/rules";
import type { SessionUser } from "@/lib/session";
import { Avatar } from "./Avatar";
import { GitHubMark, GoogleMark } from "./BrandMarks";
import { PageShell, PageTitle } from "./PageShell";
import { ThemeToggle } from "./theme";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";

type Provider = "google" | "github";
const PROVIDER_NAME: Record<Provider, string> = { google: "Google", github: "GitHub" };

/** Settings for the signed-in person: name, sign-in methods, theme, and deleting the account. */
export function SettingsPanel({ user, providers, linkError }: { user: SessionUser; providers: Provider[]; linkError: string | null }) {
  return (
    <PageShell user={user} next="/settings" className="max-w-5xl">
      <PageTitle>Settings</PageTitle>
      <div className="mt-8 divide-y border-y">
        <ProfileSection user={user} />
        <SignInSection providers={providers} linkError={linkError} />
        <Row title="Theme" description="Light, dark, or the same as your device.">
          <ThemeToggle labels />
        </Row>
        <DeleteSection email={user.email} />
      </div>
    </PageShell>
  );
}

/** One setting: what it is on the left, the controls on the right. */
function Row({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  const id = `s-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section className="grid gap-x-12 gap-y-5 py-8 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] lg:py-10" aria-labelledby={id}>
      <div>
        <h2 id={id} className="text-xl font-semibold">
          {title}
        </h2>
        {description && <p className="mt-1.5 text-sm text-secondary-foreground">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function ProfileSection({ user }: { user: SessionUser }) {
  const [saved, setSaved] = useState(user.name ?? "");
  const [name, setName] = useState(saved);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const trimmed = name.trim();
  const changed = trimmed !== saved;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changed || !trimmed) return;
    setBusy(true);
    // A lost connection throws instead of returning an error.
    const { error } = await authClient.updateUser({ name: trimmed }).catch(() => ({ error: { code: undefined, status: undefined } }));
    setBusy(false);
    if (error) return void toast.error(authErrorMessage(error.code, error.status));
    setSaved(trimmed);
    setName(trimmed);
    toast.success("Name saved");
    router.refresh(); // the header shows the name too
  };

  return (
    <Row title="Profile" description="How your name appears in the app.">
      <div className="flex items-center gap-3">
        <Avatar name={saved || null} email={user.email} image={user.image} size={48} />
        <div className="min-w-0">
          <p className="truncate font-medium">{saved || user.email.split("@")[0]}</p>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        </div>
      </div>
      <form onSubmit={save} className="mt-5">
        <label htmlFor="name" className="text-sm font-semibold">
          Name
        </label>
        <div className="mt-1.5 flex gap-2">
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME_LENGTH} autoComplete="name" className="max-w-sm" />
          <Button type="submit" size="lg" className="min-w-24 max-md:h-11" disabled={!changed || !trimmed || busy}>
            {busy ? "Saving" : "Save"}
          </Button>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">Your email can&apos;t be changed.</p>
      </form>
    </Row>
  );
}

function SignInSection({ providers, linkError }: { providers: Provider[]; linkError: string | null }) {
  /** null: still loading. */
  const [linked, setLinked] = useState<Set<string> | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<Provider | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    authClient
      .listAccounts()
      .then(({ data, error }) => (error ? setFailed(true) : setLinked(new Set((data ?? []).map((a) => a.providerId)))))
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
    if (linkError) {
      toast.error(authErrorMessage(linkError));
      // Drop ?error= so a reload doesn't show it again.
      window.history.replaceState(null, "", "/settings");
    }
  }, [linkError, load]);

  // Coming back from Google or GitHub with the Back button restores the page as it was left: let the buttons work again.
  useEffect(() => {
    const restored = (e: PageTransitionEvent) => e.persisted && setBusy(null);
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  const connect = async (provider: Provider) => {
    setBusy(provider);
    const { error } = await authClient
      .linkSocial({ provider, callbackURL: "/settings", errorCallbackURL: "/settings" })
      .catch(() => ({ error: { code: undefined, status: undefined } }));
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
    <Row title="Sign-in methods" description="Google and GitHub connect when they use the same email as this account.">
      {failed && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3">
          <p className="text-sm text-destructive">Couldn&apos;t load your sign-in methods.</p>
          <Button variant="secondary" className="max-md:h-11" onClick={load}>
            Try again
          </Button>
        </div>
      )}
      <ul className="divide-y rounded-2xl border bg-card px-4 shadow-sm">
        {rows.map((r) => {
          const on = linked?.has(r.id);
          return (
            <li key={r.id} className="flex min-h-14 items-center gap-3 py-2">
              <span className="flex size-5 items-center justify-center">{r.icon}</span>
              <span className="flex-1 font-semibold">{r.label}</span>
              {linked === null ? (
                !failed && (
                  <span className="skeleton-late">
                    <span className="block h-4 w-20 rounded-sm bg-skeleton" aria-hidden />
                    <span className="sr-only">Loading</span>
                  </span>
                )
              ) : on ? (
                <span className="flex items-center gap-1.5 text-sm text-success">
                  <Check className="size-4" aria-hidden /> {r.id === "credential" ? "Set" : "Connected"}
                </span>
              ) : r.provider ? (
                <Button variant="secondary" className="max-md:h-11" onClick={() => connect(r.provider!)} disabled={busy !== null}>
                  {busy === r.provider ? "Connecting" : "Connect"}
                </Button>
              ) : (
                <span className="text-sm text-muted-foreground">Not set</span>
              )}
            </li>
          );
        })}
      </ul>
      {linked && !linked.has("credential") && (
        <p className="mt-3 text-sm text-muted-foreground">To add a password, sign out and use “Forgot password?” on the sign-in page with this email.</p>
      )}
    </Row>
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
    <Row title="Delete account" description="Removes your account, every chat and diagram in it, and your share links. It happens at once and can't be undone.">
      <Button variant="outline" size="lg" className="border-destructive text-destructive hover:text-destructive max-md:h-11" onClick={() => setOpen(true)}>
        Delete account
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
                Everything goes, right away: your chats, diagrams, versions and share links. To confirm, type <span className="font-semibold text-foreground [overflow-wrap:anywhere]">{email}</span>.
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
              <Button type="button" size="lg" variant="secondary" className="max-md:h-11" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" size="lg" variant="destructive" className="max-md:h-11" disabled={!matches || busy}>
                {busy ? "Deleting" : "Delete for good"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Row>
  );
}
