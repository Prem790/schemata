"use client";

import { AlertCircle, ArrowLeft, Eye, EyeOff, Info } from "lucide-react";
import { identify } from "@/lib/analytics/client";
import { useEffect, useState } from "react";
import { authClient, authErrorMessage } from "@/lib/auth/client";
import { MAX_NAME_LENGTH, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/rules";
import { safeNext } from "@/lib/nextPath";
import { cn } from "@/lib/utils";
import { BrandLoader } from "./BrandLoader";
import { GitHubMark, GoogleMark } from "./BrandMarks";
import { LegalLinks } from "./LegalPage";
import { SiteHeader } from "./SiteHeader";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type Step = "login" | "signup" | "verify" | "forgot" | "reset";
type Provider = "google" | "github";
type Result = { error: { code?: string; message?: string; status: number } | null };

const RESEND_SECONDS = 60;
const textLink = "font-semibold text-foreground underline decoration-input underline-offset-4 transition-colors hover:text-link";
const BUSY: Record<Step, string> = { login: "Logging in", signup: "Creating account", verify: "Checking the code", forgot: "Sending the code", reset: "Saving your password" };

/**
 * The sign-in page: continue with Google or GitHub, or log in / sign up with email and password (verified with an
 * emailed 6-digit code); plus "forgot password" with a code. `initial` picks the tab (/login or /signup).
 * `embedded` renders just the form, for the sign-in dialog inside the app (no page frame, the address stays put).
 * `aside`: what stands beside the form on wide screens.
 */
export function AuthCard({ initial, embedded = false, onContinue, aside }: { initial: "login" | "signup"; embedded?: boolean; onContinue?: () => void; aside?: React.ReactNode }) {
  const [step, setStep] = useState<Step>(initial);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [providers, setProviders] = useState<Provider[] | null>(null);
  /** Development without email set up: codes are printed in the server terminal instead of emailed. */
  const [codesInLog, setCodesInLog] = useState(false);
  /** Set while we leave for the app or for Google/GitHub: shows the full-screen loader with this text. */
  const [leaving, setLeaving] = useState<string | null>(null);

  /**
   * Where to go once signed in: in the sign-in window, back to the page it was opened on (the chat); on /login and
   * /signup, the page in ?next= (the home page sends ?next=/), else the chats.
   */
  const nextUrl = () =>
    embedded ? window.location.pathname + window.location.search : safeNext(new URLSearchParams(window.location.search).get("next"));

  /** Leaves for the next page with a full load, so it starts with the new session. */
  const enterApp = () => {
    setLeaving("Signing you in…");
    window.location.assign(nextUrl());
  };

  // Already signed in: go to the app. Otherwise learn which buttons to show, and show an OAuth error if we came back
  // from Google or GitHub with one.
  useEffect(() => {
    fetch("/api/session")
      .then((r) => r.json())
      .then((s) => {
        if (s.user) return enterApp();
        setProviders(s.providers ?? []);
        setCodesInLog(!!s.emailCodesInLog);
      })
      .catch(() => setProviders([]));
    const oauthError = new URL(window.location.href).searchParams.get("error");
    if (oauthError) setError(authErrorMessage(oauthError));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coming back with the Back button restores the page as it was left, under the loader: take the loader away.
  useEffect(() => {
    const restored = (e: PageTransitionEvent) => e.persisted && setLeaving(null);
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  /** What to tell people after a code is sent: where to find it. */
  const sentTo = (address: string, ifAccount = false) =>
    codesInLog
      ? `Email isn't set up on this server, so the 6-digit code${ifAccount ? " (if an account uses this address)" : ""} is printed in the server terminal.`
      : ifAccount
        ? `If an account uses ${address}, we sent it a 6-digit code. It expires in 10 minutes.`
        : `We sent a 6-digit code to ${address}. It expires in 10 minutes.`;

  const go = (next: Step, message: string | null = null) => {
    setStep(next);
    setError(null);
    setInfo(message);
    setCode("");
    if (!embedded && (next === "login" || next === "signup")) window.history.replaceState(null, "", `/${next}${window.location.search}`);
  };

  /** Runs one auth call with a busy state; returns true on success, otherwise shows the error (or handles it). */
  const run = async (key: string, call: () => Promise<Result>, onError?: (code: string | undefined) => boolean) => {
    setBusy(key);
    setError(null);
    try {
      const { error: err } = await call();
      if (!err) return true;
      if (!onError?.(err.code)) setError(authErrorMessage(err.code, err.status));
      return false;
    } catch {
      setError(authErrorMessage(undefined));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const logIn = async () => {
    let unverified = false;
    const ok = await run(
      "login",
      () => authClient.signIn.email({ email, password }),
      (c) => {
        if (c !== "EMAIL_NOT_VERIFIED") return false;
        unverified = true;
        return true;
      },
    );
    if (ok) return enterApp();
    if (!unverified) return;
    // The password is right but the email isn't confirmed yet: ask for a fresh code, then enter it.
    go("verify");
    if (await run("login", () => authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" }))) {
      setInfo(`Confirm your email first. ${sentTo(email)}`);
      setResendIn(RESEND_SECONDS);
    }
  };

  const signUp = async () => {
    const ok = await run(
      "signup",
      () => authClient.signUp.email({ name: name.trim() || email.split("@")[0], email, password }),
      (c) => {
        if (c !== "EMAIL_NOT_SENT") return false;
        // The account exists but the code email failed: go to the code step, where "Send a new code" can retry.
        go("verify");
        setError(authErrorMessage(c));
        return true;
      },
    );
    if (ok) {
      go("verify", sentTo(email));
      setResendIn(RESEND_SECONDS);
    }
  };

  const verify = async () => {
    // Verifying signs the user in.
    if (await run("verify", async () => {
      const result = await authClient.emailOtp.verifyEmail({ email, otp: code });
      if (result.data?.user?.id) identify(result.data.user.id);
      return result;
    })) enterApp();
  };

  const resendVerification = async () => {
    if (await run("resend", () => authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" }))) {
      setInfo(sentTo(email));
      setResendIn(RESEND_SECONDS);
    }
  };

  const requestReset = async () => {
    if (await run("forgot", () => authClient.emailOtp.requestPasswordReset({ email }))) {
      go("reset", sentTo(email, true));
      setPassword("");
      setResendIn(RESEND_SECONDS);
    }
  };

  const resendReset = async () => {
    if (await run("resend", () => authClient.emailOtp.requestPasswordReset({ email }))) {
      setInfo(sentTo(email, true));
      setResendIn(RESEND_SECONDS);
    }
  };

  const resetPassword = async () => {
    if (!(await run("reset", () => authClient.emailOtp.resetPassword({ email, otp: code, password })))) return;
    // The reset signs out other devices; sign in here with the new password.
    if (await run("reset", () => authClient.signIn.email({ email, password }))) enterApp();
  };

  const social = async (provider: Provider) => {
    const next = nextUrl();
    const ok = await run(provider, () =>
      authClient.signIn.social({ provider, callbackURL: next, errorCallbackURL: `/login?next=${encodeURIComponent(next)}` }),
    );
    if (ok) setLeaving(`Taking you to ${provider === "google" ? "Google" : "GitHub"}…`);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === "login" || step === "signup") onContinue?.();
    ({ login: logIn, signup: signUp, verify, forgot: requestReset, reset: resetPassword })[step]();
  };

  const field = (label: string, input: React.ReactNode, extra?: React.ReactNode) => (
    <label className="block space-y-1.5">
      <span className="flex items-center justify-between text-sm font-semibold text-foreground">
        {label}
        {extra}
      </span>
      {input}
    </label>
  );
  const emailField = field(
    "Email",
    <Input
      type="email"
      required
      value={email}
      onChange={(e) => setEmail(e.target.value.trim())}
      autoComplete="email"
      placeholder="you@example.com"
      autoFocus={!embedded}
    />,
  );
  const passwordField = (autoComplete: "current-password" | "new-password", label = "Password", extra?: React.ReactNode) =>
    field(
      label,
      <div className="relative">
        <Input
          className="pr-11"
          type={showPassword ? "text" : "password"}
          required
          minLength={autoComplete === "new-password" ? MIN_PASSWORD_LENGTH : undefined}
          maxLength={MAX_PASSWORD_LENGTH}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={autoComplete}
          placeholder={autoComplete === "new-password" ? `At least ${MIN_PASSWORD_LENGTH} characters` : undefined}
        />
        <button
          type="button"
          onClick={() => setShowPassword((s) => !s)}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground"
          aria-label={showPassword ? "Hide password" : "Show password"}
        >
          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>,
      extra,
    );
  const codeField = field(
    "6-digit code",
    <Input
      className="h-14 text-center font-mono text-2xl tracking-[0.4em] max-md:h-14 md:text-2xl"
      placeholder="000000"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="\d{6}"
      maxLength={6}
      required
      value={code}
      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
      autoFocus
    />,
  );
  const resendButton = (onClick: () => void) => (
    <button type="button" onClick={onClick} disabled={busy !== null || resendIn > 0} className={`${textLink} disabled:cursor-not-allowed disabled:opacity-50`}>
      {busy === "resend" ? "Sending a new code" : resendIn > 0 ? `Send a new code in ${resendIn} s` : "Send a new code"}
    </button>
  );

  const titles: Record<Step, [string, string]> = {
    login: ["Welcome back", "Log in to see your designs."],
    signup: ["Create your account", "Save your designs and come back to them anytime."],
    verify: ["Check your email", "Enter the 6-digit code to confirm your email."],
    forgot: ["Reset your password", "We'll email you a 6-digit code."],
    reset: ["Set a new password", "Enter the code from your email and choose a new password."],
  };
  const tabs = step === "login" || step === "signup";

  if (leaving) return <BrandLoader variant="overlay" label={leaving} />;

  const card = (
    <>
      {tabs && (
        <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-sm" role="group" aria-label="Log in or sign up">
          {(["login", "signup"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={step === t}
              onClick={() => go(t)}
              className="min-h-10 rounded-md font-semibold transition-colors hover:bg-accent aria-pressed:bg-card aria-pressed:shadow-sm max-md:min-h-11 dark:aria-pressed:bg-secondary"
            >
              {t === "login" ? "Log in" : "Sign up"}
            </button>
          ))}
        </div>
      )}

      <div key={step}>
        {/* In the dialog, its own title already says why; the form's heading is only needed for the later steps. */}
        {!(embedded && tabs) && (
          <>
            <h1 className="text-3xl font-semibold tracking-[-0.025em] text-balance">{titles[step][0]}</h1>
            <p className="mt-2 text-secondary-foreground">{titles[step][1]}</p>
          </>
        )}

        {/* Google and GitHub first: the quickest way in. */}
        {tabs && (providers === null || providers.length > 0) && (
          <>
            <div className={cn("grid gap-2", !embedded && "mt-6")}>
              {providers === null && (
                <div aria-hidden className="skeleton-late grid gap-2">
                  <div className="h-11 rounded-lg bg-skeleton" />
                  <div className="h-11 rounded-lg bg-skeleton" />
                </div>
              )}
              {providers?.map((p) => (
                <Button key={p} type="button" variant="outline" size="lg" className="h-11 w-full" onClick={() => { onContinue?.(); void social(p); }} disabled={busy !== null}>
                  {p === "google" ? <GoogleMark /> : <GitHubMark />}
                  {busy === p ? "Opening" : "Continue with"} {p === "google" ? "Google" : "GitHub"}
                </Button>
              ))}
            </div>
            <div className="my-6 flex items-center gap-3 text-sm text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              or with email
              <span className="h-px flex-1 bg-border" />
            </div>
          </>
        )}

        <form onSubmit={submit} className={cn("space-y-4", !(tabs && providers?.length !== 0) && "mt-6")}>
          {step === "signup" &&
            field("Name", <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={MAX_NAME_LENGTH} placeholder="Your name" />)}
          {(step === "login" || step === "signup" || step === "forgot") && emailField}
          {step === "login" &&
            passwordField(
              "current-password",
              "Password",
              <button type="button" onClick={() => go("forgot")} className="-my-3 inline-flex min-h-11 items-center text-sm font-normal text-secondary-foreground underline decoration-input underline-offset-4 transition-colors hover:text-link">
                Forgot password?
              </button>,
            )}
          {step === "signup" && passwordField("new-password")}
          {(step === "verify" || step === "reset") && codeField}
          {step === "reset" && passwordField("new-password", "New password")}

          {info && (
            <p className="flex gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm text-secondary-foreground" role="status">
              <Info size={16} className="mt-0.5 shrink-0" />
              <span>{info}</span>
            </p>
          )}
          {error && (
            <p className="flex gap-2 rounded-lg border border-destructive px-3 py-2.5 text-sm text-destructive" role="alert">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <Button type="submit" size="lg" className="h-11 w-full text-base font-bold" disabled={busy !== null}>
            {busy === step ? BUSY[step] : { login: "Log in", signup: "Create account", verify: "Verify email", forgot: "Send code", reset: "Set password and log in" }[step]}
          </Button>
        </form>

        {step === "verify" && <p className="mt-4 text-sm text-secondary-foreground">Didn&apos;t get it? Check spam, or {resendButton(resendVerification)}</p>}
        {step === "reset" && <p className="mt-4 text-sm text-secondary-foreground">Didn&apos;t get it? {resendButton(resendReset)}</p>}
        {!tabs && (
          <button type="button" onClick={() => go("login")} className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold transition-colors hover:text-link">
            <ArrowLeft size={16} aria-hidden /> Back to log in
          </button>
        )}
      </div>
    </>
  );

  const small = "mt-5 text-sm text-secondary-foreground";
  const footnotes = (
    <>
      {step === "login" && <p className={small}>Never set a password? Use Google or GitHub with the same email, or choose “Forgot password?” to set one.</p>}
      {step === "signup" && (
        <p className={small}>
          By creating an account you agree to the{" "}
          <a href="/terms" className={textLink}>
            Terms
          </a>{" "}
          and{" "}
          <a href="/privacy" className={textLink}>
            Privacy Policy
          </a>
          .
        </p>
      )}
    </>
  );

  if (embedded) {
    return (
      <div>
        {card}
        {footnotes}
      </div>
    );
  }

  return (
    <div className="page-tint flex min-h-dvh flex-col">
      <SiteHeader next="/" />
      <main className={cn("mx-auto grid w-full max-w-[1312px] flex-1 items-center gap-10 px-4 pt-4 pb-10 sm:px-8", aside && "lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] xl:gap-20")}>
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-3xl border bg-card p-5 shadow-md sm:p-8">
            {card}
            {footnotes}
          </div>
          <LegalLinks className="mt-4 px-5 sm:px-8" />
        </div>
        {aside}
      </main>
    </div>
  );
}
