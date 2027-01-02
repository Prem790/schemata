// Central place for environment-driven settings. Read lazily so tests can override process.env.

import { type Price, parsePrices } from "@/lib/usage/cost";

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function usd(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error("Invalid USD setting: " + name);
  return value;
}

const CODE_DRAWN_DEFAULT =
  "component,sequence,usecase,class,state,communication,activity,interaction-overview,package,deployment,composite-structure,timing,profile";

export const config = {
  get llmProvider(): "gemini" | "openai" | "mock" {
    const p = process.env.LLM_PROVIDER;
    return p === "mock" || p === "openai" ? p : "gemini";
  },
  get openaiApiKey(): string | undefined {
    return process.env.OPENAI_API_KEY || undefined;
  },
  get openaiModel(): string {
    return process.env.OPENAI_MODEL || "gpt-5.4-mini";
  },
  get openaiBaseUrl(): string {
    return (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  },
  /** The model name shown in health checks and the benchmark. */
  get llmModel(): string {
    const p = this.llmProvider;
    return p === "mock" ? "mock-model" : p === "openai" ? this.openaiModel : this.geminiModel;
  },
  get geminiApiKey(): string | undefined {
    return process.env.GEMINI_API_KEY || undefined;
  },
  get geminiModel(): string {
    return process.env.GEMINI_MODEL || "gemini-3.8-flash";
  },
  /** Optional second model used when the main one is overloaded or failing. */
  get geminiFallbackModel(): string | undefined {
    return process.env.GEMINI_FALLBACK_MODEL || undefined;
  },
  /** Timeout for the design-level calls (requirements, design, review, design fix): big JSON answers. */
  get specTimeoutMs(): number {
    return int("SPEC_TIMEOUT_MS", 60_000);
  },
  /** Cap on the optional design-fix call: if it can't answer in time, the design is returned with its open issues. */
  get fixTimeoutMs(): number {
    return int("FIX_TIMEOUT_MS", 30_000);
  },
  /**
   * Diagram types drawn from the design by code (consistent by construction). Set to "" to let the model draw them.
   * Object diagrams stay model-drawn (they need example values); a type whose design section is empty also falls
   * back to the model.
   */
  get codeDrawnTypes(): string[] {
    const raw = process.env.CODE_DRAWN_TYPES;
    return (raw === undefined ? CODE_DRAWN_DEFAULT : raw).split(",").map((t) => t.trim()).filter(Boolean);
  },
  /**
   * Optional LLM architect review: review the design, fix what it finds, review again. Off by default (0): research
   * and our own runs found a separate review pass slow and not reliably better than putting the rules in the design
   * prompt. Code checks always run, with one fix call when they find problems.
   */
  get reviewRounds(): number {
    const raw = process.env.REVIEW_ROUNDS;
    const n = raw === undefined ? 0 : Number.parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 2) : 0;
  },
  get plantumlUrl(): string {
    return (process.env.PLANTUML_URL || "http://localhost:8080").replace(/\/+$/, "");
  },
  get maxPromptChars(): number {
    return int("MAX_PROMPT_CHARS", 8000);
  },
  get maxDiagrams(): number {
    return int("MAX_DIAGRAMS_PER_REQUEST", 6);
  },
  get maxRepairAttempts(): number {
    return int("MAX_REPAIR_ATTEMPTS", 2);
  },
  /** Repairs for a diagram that renders but has missing elements or UML rule issues (syntax repairs use maxRepairAttempts). */
  get maxQualityRepairs(): number {
    const raw = process.env.MAX_QUALITY_REPAIRS;
    const n = raw === undefined ? 1 : Number.parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : 1;
  },
  /** Model prices for cost tracking, from LLM_PRICES ("model=input/output" in USD per million tokens). */
  get llmPrices(): Record<string, Price> {
    return parsePrices(process.env.LLM_PRICES);
  },
  /** Model for repository analysis and chat, on the same provider (LLM_PROVIDER). Empty: the main model. */
  get repoModel(): string | undefined {
    return process.env.REPO_MODEL?.trim() || undefined;
  },
  /** GitHub token for reading public repositories (fine-grained, public repositories read-only). */
  get githubToken(): string | undefined {
    return process.env.GITHUB_TOKEN || undefined;
  },
  /** Repository analysis jobs one worker runs at the same time. */
  get workerConcurrency(): number {
    return int("WORKER_CONCURRENCY", 2);
  },
  /** Accounts allowed to open /admin (ADMIN_EMAILS, comma-separated, lowercased). */
  get adminEmails(): string[] {
    return (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
  },
  get llmTimeoutMs(): number {
    return int("LLM_TIMEOUT_MS", 45_000);
  },
  /** Postgres connection string. When empty, nothing is saved (generation still works). */
  get databaseUrl(): string | undefined {
    return process.env.DATABASE_URL || undefined;
  },
  /**
   * Public address of the app (e.g. https://schemata.co.in): sign-in redirects, cookies and links in emails use it.
   * Required in production.
   */
  get appUrl(): string {
    const url = process.env.APP_URL?.replace(/\/+$/, "");
    if (url) return url;
    if (process.env.NODE_ENV === "production") throw new Error("APP_URL must be set (e.g. https://schemata.co.in).");
    return "http://localhost:3000";
  },
  /** Sender of sign-in emails, e.g. "Schemata <no-reply@schemata.co.in>". With SES_REGION, emails go out through Amazon SES. */
  get emailFrom(): string | undefined {
    return process.env.EMAIL_FROM || undefined;
  },
  get sesRegion(): string | undefined {
    return process.env.SES_REGION || undefined;
  },
  /** OAuth apps for "Continue with Google / GitHub". A provider is offered only when both its values are set. */
  get google(): { clientId: string; clientSecret: string } | undefined {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    return clientId && clientSecret ? { clientId, clientSecret } : undefined;
  },
  get github(): { clientId: string; clientSecret: string } | undefined {
    const clientId = process.env.GITHUB_CLIENT_ID;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET;
    return clientId && clientSecret ? { clientId, clientSecret } : undefined;
  },
  /** Signs and encrypts sign-in data (session cookies, OAuth state). Required in production; a fixed dev value is used locally. */
  get sessionSecret(): string {
    const s = process.env.SESSION_SECRET;
    if (s && s.length >= 32) return s;
    if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be set (at least 32 characters, e.g. openssl rand -hex 24).");
    return "dev-only-session-secret-change-me";
  },
  /**
   * Owner's API token: lets scripts (curl, the benchmark) call /api/generate with "user_email" instead of signing in, and skips the per-user / per-IP limits. When unset, only signed-in browser sessions can generate.
   */
  get apiToken(): string | undefined {
    return process.env.API_TOKEN || undefined;
  },
  /** Cloudflare Turnstile secret: checks that a guest generation comes from a real browser. */
  get turnstileSecret(): string | undefined {
    return process.env.TURNSTILE_SECRET_KEY || undefined;
  },
  /**
   * Cloudflare Turnstile site key, shown in the page. Read at run time (the name is held in a variable so the build
   * doesn't inline it), so changing it needs a restart, not a rebuild.
   */
  get turnstileSiteKey(): string | undefined {
    const name = "NEXT_PUBLIC_TURNSTILE_SITE_KEY";
    return process.env[name] || undefined;
  },
  /** Emergency stop (deploy/ai.sh): no new design, map or answer starts, and no model is called. Everything saved still opens. */
  get aiOff(): boolean {
    return /^(1|true|yes|on)$/i.test(process.env.AI_OFF?.trim() ?? "");
  },
  get spendCaps() {
    return {
      total: usd("SPEND_CAP_USD_PER_DAY", 10),
      design: usd("SPEND_CAP_DESIGN_USD_PER_DAY", 0),
      repo: usd("SPEND_CAP_REPO_USD_PER_DAY", 0),
      repo_chat: usd("SPEND_CAP_ASK_USD_PER_DAY", 0),
    };
  },
  /** What the morning run may spend on new maps in a day (lib/repo/daily.ts). 0 turns it off. On only in production by
   * default, so a worker on a laptop never spends by itself. */
  get dailyMapsUsd(): number {
    const v = Number(process.env.DAILY_MAPS_USD || (process.env.NODE_ENV === "production" ? 1.5 : 0));
    return Number.isFinite(v) && v > 0 ? v : 0;
  },
  get spendEstimates() {
    return { design: 0.10, repo: 0.05, repo_chat: 0.005 };
  },
  /** TensorPass site key (public). Set, the Ask tab offers answers from the visitor's own AI account. */
  get aiConnectSiteKey() {
    return process.env.TENSORPASS_SITE_KEY?.trim() || undefined;
  },
  get askLimits() {
    const cap = Number(process.env.REPO_CHAT_DAILY_CAP ?? 100);
    return {
      global: Number.isSafeInteger(cap) && cap >= 0 ? cap : 0,
      guest: int("RATE_ASK_GUEST_PER_DAY", 3),
      user: int("RATE_ASK_USER_PER_DAY", 20),
      /** Everyone on one network together (0: no limit). */
      network: Math.max(0, Number(process.env.RATE_ASK_IP_PER_DAY || 40) || 0),
      guestAttempts: int("RATE_ASK_GUEST_ATTEMPTS_PER_DAY", 6),
      userAttempts: int("RATE_ASK_USER_ATTEMPTS_PER_DAY", 40),
    };
  },
  /** Generation limits (rolling windows; 0 = unlimited). */
  get rateLimits() {
    const n = (name: string, fallback: number) => {
      const raw = process.env[name];
      const v = raw === undefined || raw === "" ? fallback : Number.parseInt(raw, 10);
      return Number.isFinite(v) && v >= 0 ? v : fallback;
    };
    return {
      userConcurrent: n("RATE_USER_CONCURRENT", 3),
      userPer10Min: n("RATE_USER_PER_10_MIN", 10),
      userPerDay: n("RATE_USER_PER_DAY", 30),
      ipPerDay: n("RATE_IP_PER_DAY", 50),
      globalPerDay: n("RATE_GLOBAL_PER_DAY", 300),
      /** Guests (no account): designs per browser, and per network, in 24 hours. */
      guestPerDay: n("RATE_GUEST_PER_DAY", 3),
      guestIpPerDay: n("RATE_GUEST_IP_PER_DAY", 10),
      /** Fresh repository analyses in 24 hours: per signed-in user, per guest, per network for guests, app-wide. */
      repoUserPerDay: n("RATE_REPO_USER_PER_DAY", 5),
      repoGuestPerDay: n("RATE_REPO_GUEST_PER_DAY", 1),
      repoGuestIpPerDay: n("RATE_REPO_GUEST_IP_PER_DAY", 3),
      /** Everyone on one network together, signed in or not: stops one person with many accounts. */
      repoIpPerDay: n("RATE_REPO_IP_PER_DAY", 10),
      repoGlobalPerDay: n("RATE_REPO_GLOBAL_PER_DAY", 50),
    };
  },
  /** With a fallback model, give up on a slow main model after this long instead of the full timeout. */
  get failoverTimeoutMs(): number {
    return int("FAILOVER_TIMEOUT_MS", 25_000);
  },
  /** Bearer token for GET /api/feedback/export (training data). When unset, the export is disabled. */
  get exportToken(): string | undefined {
    return process.env.EXPORT_TOKEN || undefined;
  },
  get renderTimeoutMs(): number {
    return int("RENDER_TIMEOUT_MS", 10_000);
  },
};
