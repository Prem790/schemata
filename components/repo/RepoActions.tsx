"use client";
import { track, visitorHeaders } from "@/lib/analytics/client";

import { MapSkeleton } from "./MapSkeleton";
import { RefreshCw, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTurnstile } from "@/components/Turnstile";

const repos = (n: number) => `${n} ${n === 1 ? "repository" : "repositories"}`;

/** The line under "Generate diagram": what a click costs, and for a signed-in user how many are left today. */
export function allowanceText(admin: boolean, guest: boolean, usage: { limit: number; remaining: number } | null, allowance: { user: number; guest: number }): string {
  if (admin) return "Free for admins.";
  if (guest) {
    const signedIn = allowance.user > 0 ? `${allowance.user} a day when signed in` : "more when signed in";
    return allowance.guest > 0 ? `Free: ${repos(allowance.guest)} a day without an account, ${signedIn}.` : `Sign in to analyse a repository, ${signedIn}.`;
  }
  if (allowance.user <= 0) return "";
  if (!usage) return `Uses 1 of your ${allowance.user} daily repository analyses.`;
  if (usage.remaining <= 0) return `You've used all ${usage.limit} repository analyses for today.`;
  return `Uses 1 analysis · ${usage.remaining} of ${usage.limit} left today.`;
}

/** generate: no diagram yet. refresh: newer commits. upgrade: made by an older engine. admin: the owner's free rerun. */
type Mode = "generate" | "refresh" | "upgrade" | "admin";
type Initial = { status: "queued" | "running" | "failed"; progress: string | null; error: string | null } | null;

/**
 * The only way an analysis starts: a person clicks "Generate diagram" (or "Refresh" on an outdated one). Guests pass
 * the bot check on that click. While it runs, the page shows its progress, then reloads with the result.
 */
export function RepoActions({
  owner,
  name,
  mode,
  guest,
  admin = false,
  usage = null,
  allowance,
  turnstileSiteKey,
  initial,
  pagePath,
}: {
  owner: string;
  name: string;
  mode: Mode;
  guest: boolean;
  admin?: boolean;
  /** Today's repository analyses for a signed-in user, when known. */
  usage?: { limit: number; remaining: number } | null;
  /** Daily limits from the server's settings, so the text never disagrees with them. */
  allowance: { user: number; guest: number };
  turnstileSiteKey: string | null;
  initial: Initial;
  pagePath: string;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "starting" | "running">(initial && initial.status !== "failed" ? "running" : "idle");
  const [progress, setProgress] = useState<string | null>(initial?.progress ?? null);
  const [error, setError] = useState<{ message: string; signIn?: boolean; limited?: boolean } | null>(initial?.status === "failed" ? { message: friendly(initial.error) } : null);
  // The bot check's script loads only when a guest clicks, so viewing a repository page never downloads it.
  const [armed, setArmed] = useState(false);
  const turnstile = useTurnstile(guest ? (armed ? turnstileSiteKey : undefined) : null);
  const started = useRef(Date.now());

  // While an analysis runs: ask where it stands every 1.5 s; reload the page when it's ready.
  useEffect(() => {
    if (phase !== "running") return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch(`/api/repos/status?owner=${encodeURIComponent(owner)}&name=${encodeURIComponent(name)}`, { cache: "no-store" });
        const s = await r.json();
        if (stop) return;
        // "none": nothing is running and no current analysis came out (for example a worker still on an older
        // engine finished the job). Stop waiting and show what there is.
        if (s.state === "ready" || s.state === "none") return finish();
        if (s.state === "failed") {
          setPhase("idle");
          setError({ message: friendly(s.error) });
          return;
        }
        setProgress(s.progress ?? (s.state === "queued" ? "Waiting for a free worker" : null));
      } catch {}
      if (!stop) setTimeout(tick, 1500);
    };
    const t = setTimeout(tick, 800);
    return () => {
      stop = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- finish only uses state setters and the router
  }, [phase, owner, name, router]);

  // Back to the button, then reload the page's data. The button can stay on the page after the reload (the admin bar
  // and the notices keep it), so it must not be left showing the progress line.
  const finish = () => {
    setPhase("idle");
    setProgress(null);
    router.refresh();
  };

  const start = async (force = mode === "admin") => {
    setError(null);
    setPhase("starting");
    started.current = Date.now();
    if (guest && turnstileSiteKey) {
      setProgress("Checking that you're a person");
      setArmed(true);
    }
    const token = guest && turnstileSiteKey ? await turnstile.getToken() : undefined;
    if(guest && turnstileSiteKey && !token){
      setPhase("idle");
      setError({message:"The check that you're a person didn't finish. Try again, or sign in.",signIn:true});
      return;
    }
    setProgress("Starting");
    const res = await fetch("/api/repos/analyse", {
      method: "POST",
      headers: { ...visitorHeaders(), "content-type": "application/json" },
      body: JSON.stringify({ owner, name, turnstile_token: token, regenerate: force || undefined }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (res?.ok && body?.status === "ready") return finish();
    if (res?.ok) {
      setProgress("Starting");
      return setPhase("running");
    }
    setPhase("idle");
    const limited = res?.status === 429 && !!body?.error?.signInHelps;
    if (limited) track("signup_prompt_shown", {trigger:"limit"});
    setError({ limited, message: body?.error?.message ?? "Couldn't start the analysis. Try again in a minute.", signIn: !!body?.error?.signInHelps || (guest && !!body?.error?.code?.startsWith("bot_check")) });
  };

  const check = guest && <div ref={turnstile.ref} className="empty:hidden" />;
  if (phase !== "idle") {
    const status = (progress ?? "Starting").replace(/[.…]+$/, "");
    if (mode === "generate")
      return (
        <div className="space-y-3">
          {check}
          <MapSkeleton status={status} note="Usually under a minute. You can leave this page and come back." />
        </div>
      );
    return (
      <div>
        {check}
        <p role="status" aria-live="polite" className="text-sm text-foreground">
          {status}
        </p>
      </div>
    );
  }

  const problem = error && (
    <p role="alert" className="text-sm text-destructive">
      {error.message}{" "}
      {error.signIn && (
        <Link onClick={() => error.limited && track("signup_prompt_clicked", { trigger: "limit" })} className="font-medium underline underline-offset-2" href={`/login?next=${encodeURIComponent(pagePath)}`}>
          Sign in
        </Link>
      )}
    </p>
  );
  if (mode === "generate")
    return (
      <section className="rounded-3xl border bg-card px-6 py-14 text-center shadow-md sm:py-20">
        <h2 className="text-2xl font-semibold tracking-tight">{error ? "The map didn't finish" : "No map yet"}</h2>
        <div className="mx-auto mt-2 max-w-xl text-secondary-foreground">
          {problem ?? <p>Schemata reads this repository&apos;s file tree, README and key files, then draws its parts, how they connect and how it works.</p>}
        </div>
        {check}
        <Button className="mt-7 h-12 px-6 text-base font-bold" onClick={() => void start()}>
          <Sparkles className="size-4" aria-hidden /> {error ? "Try again" : "Generate diagram"}
        </Button>
        <p className="mt-3 text-xs text-muted-foreground">{allowanceText(admin, guest, usage, allowance)}</p>
      </section>
    );
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
      {check}
      <Button variant="secondary" size="sm" onClick={() => void start()}>
        <RefreshCw className="size-3.5" aria-hidden /> {error ? "Try again" : mode === "admin" ? "Regenerate" : "Update"}
      </Button>
      {problem}
    </div>
  );
}

/** Errors from the worker, in words for people. */
function friendly(error: string | null | undefined): string {
  if (!error) return "The analysis didn't finish. Try again.";
  if (/private|doesn't exist|refused|empty|no commits/i.test(error)) return error;
  if (/rate limit/i.test(error)) return "GitHub is busy right now. Try again in a few minutes.";
  return "The analysis didn't finish. Try again; it won't count against your allowance.";
}
