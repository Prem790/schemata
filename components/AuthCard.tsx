"use client";

import { AlertCircle, ArrowLeft, Eye, EyeOff, Info, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { authClient, authErrorMessage } from "@/lib/auth/client";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/rules";
import { safeNext } from "@/lib/nextPath";
import { cn } from "@/lib/utils";
import { BrandLoader } from "./BrandLoader";
import { LegalLinks } from "./LegalPage";
import { Logo } from "./Logo";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type Step = "login" | "signup" | "verify" | "forgot" | "reset";
type Provider = "google" | "github";
type Result = { error: { code?: string; message?: string; status: number } | null };

const RESEND_SECONDS = 60;
const textLink = "font-medium text-foreground underline-offset-2 hover:underline";

/**
 * The sign-in page: continue with Google or GitHub, or log in / sign up with email and password (verified with an
 * emailed 6-digit code); plus "forgot password" with a code. `initial` picks the tab (/login or /signup).
 * `embedded` renders just the form, for the sign-in dialog inside the app (no page frame, the address stays put).
 */
export function AuthCard({ initial, embedded = false }: { initial: "login" | "signup"; embedded?: boolean }) {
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
    const ok = await run(
      "login",
      () => authClient.signIn.email({ email, password }),
      (c) => {
        if (c !== "EMAIL_NOT_VERIFIED") return false;
        // Not verified yet: a fresh code was just sent, so go straight to entering it.
        go("verify", `Confirm your email first. ${sentTo(email)}`);
        setResendIn(RESEND_SECONDS);
        return true;
      },
    );
    if (ok) enterApp();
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
    if (await run("verify", () => authClient.emailOtp.verifyEmail({ email, otp: code }))) enterApp();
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
    ({ login: logIn, signup: signUp, verify, forgot: requestReset, reset: resetPassword })[step]();
  };

  const field = (label: string, input: React.ReactNode, aside?: React.ReactNode) => (
    <label className="block space-y-1.5">
      <span className="flex items-center justify-between text-xs font-medium text-foreground">
        {label}
        {aside}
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
  const passwordField = (autoComplete: "current-password" | "new-password", label = "Password", aside?: React.ReactNode) =>
    field(
      label,
      <div className="relative">
        <Input
          className="pr-10"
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
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground"
          aria-label={showPassword ? "Hide password" : "Show password"}
        >
          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>,
      aside,
    );
  const codeField = field(
    "6-digit code",
    <Input
      className="h-12 text-center font-mono text-xl tracking-[0.5em] md:text-xl"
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
      {resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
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
        <div className="mb-6 grid grid-cols-2 rounded-lg bg-muted p-1 text-sm" role="tablist" aria-label="Log in or sign up">
          {(["login", "signup"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={step === t}
              onClick={() => go(t)}
              className={cn(
                "rounded-md py-1.5 font-medium transition-colors",
                step === t ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t === "login" ? "Log in" : "Sign up"}
            </button>
          ))}
        </div>
      )}

      {/* Each step slides in, so moving from "log in" to "enter the code" reads as one flow. */}
      <div key={step} className="animate-in fade-in-0 slide-in-from-bottom-1 duration-200">
        {/* In the dialog, its own title already says why; the form's heading is only needed for the later steps. */}
        {!(embedded && tabs) && (
          <>
            <h1 className="text-xl font-semibold tracking-tight">{titles[step][0]}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{titles[step][1]}</p>
          </>
        )}

        {/* Google and GitHub first: the quickest way in. */}
        {tabs && providers && providers.length > 0 && (
          <>
            <div className={cn("grid gap-2", !embedded && "mt-6")}>
              {providers.map((p) => (
                <Button key={p} type="button" variant="outline" size="lg" className="w-full" onClick={() => social(p)} disabled={busy !== null}>
                  {busy === p ? <Loader2 className="animate-spin" /> : p === "google" ? <GoogleMark /> : <GitHubMark />}
                  {p === "google" ? "Continue with Google" : "Continue with GitHub"}
                </Button>
              ))}
            </div>
            <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              or with email
              <span className="h-px flex-1 bg-border" />
            </div>
          </>
        )}

        <form onSubmit={submit} className={cn("space-y-4", !(tabs && providers?.length) && "mt-6")}>
          {step === "signup" &&
            field("Name", <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} placeholder="Your name" />)}
          {(step === "login" || step === "signup" || step === "forgot") && emailField}
          {step === "login" &&
            passwordField(
              "current-password",
              "Password",
              <button type="button" onClick={() => go("forgot")} className="text-xs font-normal text-muted-foreground hover:text-foreground hover:underline">
                Forgot password?
              </button>,
            )}
          {step === "signup" && passwordField("new-password")}
          {(step === "verify" || step === "reset") && codeField}
          {step === "reset" && passwordField("new-password", "New password")}

          {info && (
            <p className="flex gap-2 rounded-lg bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground" role="status">
              <Info size={14} className="mt-0.5 shrink-0" />
              <span>{info}</span>
            </p>
          )}
          {error && (
            <p className="flex gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive" role="alert">
              <AlertCircle size={14} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={busy !== null}>
            {busy === step ? (
              <Loader2 className="animate-spin" />
            ) : (
              { login: "Log in", signup: "Create account", verify: "Verify email", forgot: "Send code", reset: "Set password and log in" }[step]
            )}
          </Button>
        </form>

        {step === "verify" && <p className="mt-4 text-center text-xs text-muted-foreground">Didn&apos;t get it? Check spam, or {resendButton(resendVerification)}</p>}
        {step === "reset" && <p className="mt-4 text-center text-xs text-muted-foreground">Didn&apos;t get it? {resendButton(resendReset)}</p>}
        {!tabs && (
          <div className="mt-4 flex justify-center">
            <button type="button" onClick={() => go("login")} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft size={13} /> Back to log in
            </button>
          </div>
        )}

        {step === "login" && (
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Don&apos;t have an account?{" "}
            <button type="button" onClick={() => go("signup")} className={textLink}>
              Create one
            </button>
          </p>
        )}
        {step === "signup" && (
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Already have an account?{" "}
            <button type="button" onClick={() => go("login")} className={textLink}>
              Log in
            </button>
          </p>
        )}
      </div>
    </>
  );

  const footnotes = (
    <>
      {step === "login" && (
        <p className="mt-4 text-center text-xs leading-5 text-muted-foreground">
          Used Schemata before with just your email? Continue with Google or GitHub on that email, or choose “Forgot password?” to set a
          password. Your chats are still there.
        </p>
      )}
      {step === "signup" && (
        <p className="mt-4 text-center text-xs leading-5 text-muted-foreground">
          By creating an account you agree to the{" "}
          <a href="/terms" className="underline underline-offset-2 hover:text-foreground">
            Terms
          </a>{" "}
          and{" "}
          <a href="/privacy" className="underline underline-offset-2 hover:text-foreground">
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
    <main className="canvas-grid flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <a href="/" className="mx-auto mb-6 flex w-fit items-center gap-2.5 rounded-md" aria-label="Schemata home">
          <Logo size={30} />
          <span className="text-lg font-semibold tracking-tight">Schemata</span>
        </a>
        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">{card}</div>
        {footnotes}
        <LegalLinks className="mt-4 text-center text-muted-foreground" />
      </div>
    </main>
  );
}

/** Google's "G" mark, as its sign-in branding guidelines ask for on a sign-in button. */
function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** GitHub's mark, for the "Continue with GitHub" button. */
function GitHubMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
