"use client";

import { ArrowLeft, Eye, EyeOff, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { authClient, authErrorMessage } from "@/lib/auth/client";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/rules";
import { BrandLoader } from "./BrandLoader";
import { LegalLinks } from "./LegalPage";
import { Logo } from "./Logo";

type Step = "login" | "signup" | "verify" | "forgot" | "reset";
type Provider = "google" | "github";
type Result = { error: { code?: string; message?: string; status: number } | null };

const RESEND_SECONDS = 60;
const input =
  "w-full rounded-lg border border-zinc-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-zinc-400 dark:border-zinc-700 dark:focus:border-zinc-500";
const primary =
  "inline-flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900";
const textLink = "font-medium text-zinc-900 underline-offset-2 hover:underline dark:text-zinc-100";


/**
 * The sign-in page: log in or sign up with email and password (verified with an emailed 6-digit code), or continue
 * with Google or GitHub; plus "forgot password" with a code. `initial` picks the tab (/login or /signup).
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
  /** Set while we leave for the app or for Google/GitHub: shows the full-screen loader with this text. */
  const [leaving, setLeaving] = useState<string | null>(null);

  /** Leaves the sign-in page for the app with a full load, so the app starts with the new session. */
  const enterApp = () => {
    setLeaving("Signing you in…");
    window.location.assign("/");
  };

  // Already signed in: go to the app. Otherwise learn which buttons to show, and show an OAuth error if we came back
  // from Google or GitHub with one.
  useEffect(() => {
    fetch("/api/session")
      .then((r) => r.json())
      .then((s) => (s.user ? enterApp() : setProviders(s.providers ?? [])))
      .catch(() => setProviders([]));
    const oauthError = new URL(window.location.href).searchParams.get("error");
    if (oauthError) setError(authErrorMessage(oauthError));
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const go = (next: Step, message: string | null = null) => {
    setStep(next);
    setError(null);
    setInfo(message);
    setCode("");
    if (!embedded && (next === "login" || next === "signup")) window.history.replaceState(null, "", `/${next}`);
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
        // Not verified yet: a fresh code was just emailed, so go straight to entering it.
        go("verify", `Confirm your email first: we sent a 6-digit code to ${email}.`);
        setResendIn(RESEND_SECONDS);
        return true;
      },
    );
    if (ok) enterApp();
  };

  const signUp = async () => {
    const ok = await run("signup", () => authClient.signUp.email({ name: name.trim() || email.split("@")[0], email, password }));
    if (ok) {
      go("verify", `We sent a 6-digit code to ${email}. It expires in 10 minutes.`);
      setResendIn(RESEND_SECONDS);
    }
  };

  const verify = async () => {
    // Verifying signs the user in.
    if (await run("verify", () => authClient.emailOtp.verifyEmail({ email, otp: code }))) enterApp();
  };

  const resendVerification = async () => {
    if (await run("resend", () => authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" }))) {
      setInfo(`We sent a new code to ${email}.`);
      setResendIn(RESEND_SECONDS);
    }
  };

  const requestReset = async () => {
    if (await run("forgot", () => authClient.emailOtp.requestPasswordReset({ email }))) {
      go("reset", `If an account uses ${email}, we sent it a 6-digit code. It expires in 10 minutes.`);
      setPassword("");
      setResendIn(RESEND_SECONDS);
    }
  };

  const resendReset = async () => {
    if (await run("resend", () => authClient.emailOtp.requestPasswordReset({ email }))) {
      setInfo(`We sent a new code to ${email}.`);
      setResendIn(RESEND_SECONDS);
    }
  };

  const resetPassword = async () => {
    if (!(await run("reset", () => authClient.emailOtp.resetPassword({ email, otp: code, password })))) return;
    // The reset signs out other devices; sign in here with the new password.
    if (await run("reset", () => authClient.signIn.email({ email, password }))) enterApp();
  };

  const social = async (provider: Provider) => {
    const ok = await run(provider, () => authClient.signIn.social({ provider, callbackURL: "/", errorCallbackURL: "/login" }));
    if (ok) setLeaving(`Taking you to ${provider === "google" ? "Google" : "GitHub"}…`);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    ({ login: logIn, signup: signUp, verify, forgot: requestReset, reset: resetPassword })[step]();
  };

  const emailField = (
    <input
      className={input}
      placeholder="Email"
      type="email"
      required
      value={email}
      onChange={(e) => setEmail(e.target.value.trim())}
      autoComplete="email"
      aria-label="Email"
      autoFocus
    />
  );
  const passwordField = (autoComplete: "current-password" | "new-password", placeholder = "Password") => (
    <div className="relative">
      <input
        className={`${input} pr-9`}
        placeholder={placeholder}
        type={showPassword ? "text" : "password"}
        required
        minLength={autoComplete === "new-password" ? MIN_PASSWORD_LENGTH : undefined}
        maxLength={MAX_PASSWORD_LENGTH}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete={autoComplete}
        aria-label={placeholder}
      />
      <button
        type="button"
        onClick={() => setShowPassword((s) => !s)}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
        aria-label={showPassword ? "Hide password" : "Show password"}
      >
        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
  const codeField = (
    <input
      className={`${input} text-center font-mono text-lg tracking-[0.5em]`}
      placeholder="000000"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="\d{6}"
      maxLength={6}
      required
      value={code}
      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
      aria-label="6-digit code"
      autoFocus
    />
  );
  const submitButton = (label: string) => (
    <button type="submit" disabled={busy !== null} className={primary}>
      {busy === step ? <Loader2 size={16} className="animate-spin" /> : label}
    </button>
  );
  const resendButton = (onClick: () => void) => (
    <button type="button" onClick={onClick} disabled={busy !== null || resendIn > 0} className={`${textLink} disabled:cursor-not-allowed disabled:opacity-50`}>
      {resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
    </button>
  );
  const backToLogin = (
    <button type="button" onClick={() => go("login")} className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
      <ArrowLeft size={13} /> Back to log in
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
  const Shell = embedded ? "div" : "main";
  if (leaving) return <BrandLoader variant="overlay" label={leaving} />;

  return (
    <Shell className={embedded ? undefined : "flex min-h-dvh items-center justify-center p-4"}>
      <div className="w-full max-w-sm">
        <div className={embedded ? "hidden" : "mb-6 flex items-center justify-center gap-2.5"}>
          <Logo size={30} />
          <span className="text-lg font-semibold tracking-tight">Schemata</span>
        </div>
        <div className={embedded ? undefined : "rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"}>
          {tabs && (
            <div className="mb-5 grid grid-cols-2 rounded-lg bg-zinc-100 p-1 text-sm dark:bg-zinc-800" role="tablist">
              {(["login", "signup"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={step === t}
                  onClick={() => go(t)}
                  className={`rounded-md py-1.5 font-medium transition-colors ${step === t ? "bg-white shadow-sm dark:bg-zinc-900" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"}`}
                >
                  {t === "login" ? "Log in" : "Sign up"}
                </button>
              ))}
            </div>
          )}

          <h1 className="text-lg font-semibold tracking-tight">{titles[step][0]}</h1>
          <p className="mt-1 text-sm text-zinc-500">{titles[step][1]}</p>

          <form onSubmit={submit} className="mt-5 space-y-3">
            {step === "signup" && (
              <input className={input} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" aria-label="Name" maxLength={80} />
            )}
            {(step === "login" || step === "signup" || step === "forgot") && emailField}
            {step === "login" && passwordField("current-password")}
            {step === "signup" && passwordField("new-password", `Password (at least ${MIN_PASSWORD_LENGTH} characters)`)}
            {(step === "verify" || step === "reset") && codeField}
            {step === "reset" && passwordField("new-password", `New password (at least ${MIN_PASSWORD_LENGTH} characters)`)}

            {step === "login" && (
              <div className="flex justify-end">
                <button type="button" onClick={() => go("forgot")} className="text-xs text-zinc-500 hover:text-zinc-900 hover:underline dark:hover:text-zinc-100">
                  Forgot password?
                </button>
              </div>
            )}

            {info && <p className="text-xs text-zinc-600 dark:text-zinc-400">{info}</p>}
            {error && (
              <p className="text-xs text-red-600" role="alert">
                {error}
              </p>
            )}

            {submitButton({ login: "Log in", signup: "Create account", verify: "Verify email", forgot: "Send code", reset: "Set password and log in" }[step])}
          </form>

          {step === "verify" && <p className="mt-4 text-center text-xs text-zinc-500">Didn&apos;t get it? Check spam, or {resendButton(resendVerification)}</p>}
          {step === "reset" && <p className="mt-4 text-center text-xs text-zinc-500">Didn&apos;t get it? {resendButton(resendReset)}</p>}
          {!tabs && <div className="mt-4 flex justify-center">{backToLogin}</div>}

          {tabs && providers && providers.length > 0 && (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-zinc-400">
                <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
                or continue with
                <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
              </div>
              <div className="grid gap-2">
                {providers.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => social(p)}
                    disabled={busy !== null}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 px-4 py-2 text-sm font-medium transition-colors hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  >
                    {busy === p ? <Loader2 size={16} className="animate-spin" /> : p === "google" ? <GoogleMark /> : <GitHubMark />}
                    {p === "google" ? "Continue with Google" : "Continue with GitHub"}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === "login" && (
            <p className="mt-5 text-center text-xs text-zinc-500">
              Don&apos;t have an account?{" "}
              <button type="button" onClick={() => go("signup")} className={textLink}>
                Create one
              </button>
            </p>
          )}
          {step === "signup" && (
            <p className="mt-5 text-center text-xs text-zinc-500">
              Already have an account?{" "}
              <button type="button" onClick={() => go("login")} className={textLink}>
                Log in
              </button>
            </p>
          )}
        </div>

        {step === "login" && (
          <p className="mt-4 text-center text-xs leading-5 text-zinc-500">
            Used Schemata before with just your email? Continue with Google or GitHub on that email, or choose “Forgot password?” to set a
            password. Your chats are still there.
          </p>
        )}
        {step === "signup" && (
          <p className="mt-4 text-center text-xs leading-5 text-zinc-500">
            By creating an account you agree to the{" "}
            <a href="/terms" className="underline-offset-2 hover:underline">
              Terms
            </a>{" "}
            and{" "}
            <a href="/privacy" className="underline-offset-2 hover:underline">
              Privacy Policy
            </a>
            .
          </p>
        )}
        {!embedded && <LegalLinks className="mt-4 text-center" />}
      </div>
    </Shell>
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
