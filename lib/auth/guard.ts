import { clientIp } from "@/lib/session";
import { MAX_NAME_LENGTH } from "./rules";

/**
 * Stands in front of Better Auth (app/api/auth/[...all]/route.ts). Better Auth limits each IP address; this adds what
 * an attacker with many addresses gets around, and keeps every endpoint we don't use closed:
 * - only the endpoints the app calls are open;
 * - wrong passwords are limited per account, and code emails per address they go to, from any number of IPs;
 * - only the fields our forms send are passed on.
 * The answers are the same whether or not an email has an account.
 * Counts are in memory, like Better Auth's own: there is one app server.
 */

export const OPEN = new Set([
  "POST /sign-in/email",
  "POST /sign-in/social",
  "POST /sign-up/email",
  "POST /sign-out",
  "POST /update-user",
  // Settings: how this account signs in, and connecting Google or GitHub with the same email.
  "GET /list-accounts",
  "POST /link-social",
  "POST /email-otp/send-verification-otp",
  "POST /email-otp/verify-email",
  "POST /email-otp/request-password-reset",
  "POST /email-otp/reset-password",
  "GET /callback/google",
  "GET /callback/github",
]);
/** These send an email to the address in the request. */
const SENDS_EMAIL = new Set(["/sign-up/email", "/email-otp/send-verification-otp", "/email-otp/request-password-reset"]);
const MAX_BODY = 16_384;

const MINUTE = 60_000;
type Limit = { max: number; ms: number };
/** Wrong passwords for one account. Google, GitHub and a password reset still work while it lasts. */
const PASSWORD: Limit[] = [{ max: 10, ms: 15 * MINUTE }];
/** Emails to one address, and emails asked for by one network (many people can share one). */
const EMAILS_TO: Limit[] = [{ max: 5, ms: 60 * MINUTE }, { max: 10, ms: 24 * 60 * MINUTE }];
const EMAILS_BY: Limit[] = [{ max: 100, ms: 24 * 60 * MINUTE }];

const MAX_KEYS = 100_000;
/** Counts per key in fixed windows. take() counts first, so requests at the same moment can't all slip through. */
class Counter {
  private counts = new Map<string, { n: number; until: number }>();
  constructor(private limits: Limit[]) {}
  private entry(key: string, { ms }: Limit, now: number) {
    const k = `${ms}:${key}`;
    const found = this.counts.get(k);
    if (found && found.until > now) return found;
    if (this.counts.size >= MAX_KEYS) this.prune(now);
    const fresh = { n: 0, until: now + ms };
    this.counts.delete(k);
    this.counts.set(k, fresh);
    return fresh;
  }
  private prune(now: number) {
    for (const [k, v] of this.counts) if (v.until <= now) this.counts.delete(k);
    // Still full: the oldest go.
    for (const k of this.counts.keys()) {
      if (this.counts.size < MAX_KEYS) break;
      this.counts.delete(k);
    }
  }
  take(key: string, now = Date.now()): boolean {
    const entries = this.limits.map((l) => ({ l, e: this.entry(key, l, now) }));
    if (entries.some(({ l, e }) => e.n >= l.max)) return false;
    for (const { e } of entries) e.n++;
    return true;
  }
  giveBack(key: string) {
    for (const l of this.limits) {
      const e = this.counts.get(`${l.ms}:${key}`);
      if (e && e.n > 0) e.n--;
    }
  }
  clear(key: string) {
    for (const l of this.limits) this.counts.delete(`${l.ms}:${key}`);
  }
}

/** One inbox, however its address is written: you+anything@… (and, at Gmail, dots) reach the same person. */
export function inbox(email: string): string {
  const [name, domain = ""] = email.trim().toLowerCase().split("@");
  const plain = name.split("+")[0];
  const gmail = domain === "gmail.com" || domain === "googlemail.com";
  return `${gmail ? plain.replaceAll(".", "") : plain}@${gmail ? "gmail.com" : domain}`;
}

/** One network: an IPv6 customer has a whole /64 of addresses to switch between. */
export function network(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head, tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const all = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return all.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, "")).join(":");
}

const refuse = (status: number, code: string, message: string) => Response.json({ code, message }, { status });
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The fields each form sends; anything else in the request is dropped. Null: the request makes no sense. */
function fields(path: string, body: Record<string, unknown>): Record<string, unknown> | null {
  const name = text(body.name).trim();
  if (path === "/update-user") return name && name.length <= MAX_NAME_LENGTH ? { name } : null;
  if (path === "/sign-up/email") return name.length <= MAX_NAME_LENGTH ? { name, email: body.email, password: body.password } : null;
  if (path === "/email-otp/send-verification-otp") return body.type === "email-verification" ? { email: body.email, type: body.type } : null;
  return body;
}

export function createAuthGuard({ limits }: { limits: boolean }) {
  const passwords = new Counter(PASSWORD);
  const emailsTo = new Counter(EMAILS_TO);
  const emailsBy = new Counter(EMAILS_BY);

  return async function guard(req: Request, handle: (req: Request) => Promise<Response>): Promise<Response> {
    const path = new URL(req.url).pathname.replace(/^\/api\/auth/, "");
    if (!OPEN.has(`${req.method} ${path}`)) return refuse(404, "NOT_FOUND", "Not found.");
    if (req.method !== "POST") return handle(req);

    if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return refuse(413, "TOO_LARGE", "That request is too large.");
    const raw = await req.text();
    if (raw.length > MAX_BODY) return refuse(413, "TOO_LARGE", "That request is too large.");
    let parsed: unknown;
    try {
      parsed = raw ? JSON.parse(raw) : {};
    } catch {
      parsed = null;
    }
    const body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? fields(path, parsed as Record<string, unknown>) : null;
    if (!body) return refuse(400, "INVALID_REQUEST", "That request isn't valid.");

    const headers = new Headers(req.headers);
    headers.delete("content-length");
    headers.set("content-type", "application/json");
    const next = () => handle(new Request(req.url, { method: "POST", headers, body: JSON.stringify(body) }));
    const email = text(body.email).trim().toLowerCase();
    if (!limits || !email) return next();

    if (path === "/sign-in/email") {
      if (!passwords.take(email)) return refuse(429, "ACCOUNT_LIMIT", "Too many tries for this account. Wait 15 minutes, or reset your password.");
      const res = await next();
      if (res.ok) passwords.clear(email);
      else if (res.status !== 401) passwords.giveBack(email); // not a wrong password
      return res;
    }
    if (SENDS_EMAIL.has(path)) {
      const to = inbox(email);
      const by = network(clientIp(req));
      if (!emailsBy.take(by)) return refuse(429, "EMAIL_LIMIT", "Too many emails from your network today. Try again tomorrow.");
      if (!emailsTo.take(to)) {
        emailsBy.giveBack(by);
        return refuse(429, "EMAIL_LIMIT", "We've sent this address several emails. Use the latest code, or try again in an hour.");
      }
      const res = await next();
      // Refused before any email went out (a weak password, too fast from one address).
      if (res.status >= 400 && res.status < 500) {
        emailsTo.giveBack(to);
        emailsBy.giveBack(by);
      }
      return res;
    }
    const res = await next();
    if (path === "/email-otp/reset-password" && res.ok) passwords.clear(email);
    return res;
  };
}
