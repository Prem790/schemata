// Sign-in against a real Postgres when TEST_DATABASE_URL is set (skipped otherwise), e.g.
//   TEST_DATABASE_URL=postgres://uml:uml@localhost:5433/uml_chat_test npm test
// Starts from a database as it was before sign-in existed (migrations 001-007 plus a user from the old email-only
// sign-in with a chat), applies the auth migration, then runs the real Better Auth flows. Emails are captured
// instead of sent; Google is a stub provider fed through Better Auth's own account-linking code.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import type { GoogleProfile } from "better-auth/social-providers";
import type { Email } from "@/lib/email/send";

const url = process.env.TEST_DATABASE_URL;

const sent: Email[] = [];
vi.mock("@/lib/email/send", () => ({
  emailConfigured: () => true,
  sendEmail: async (e: Email) => {
    sent.push(e);
  },
  sendEmailLater: (e: Email) => void sent.push(e),
}));

/** The 6-digit code in the latest email to this address. */
function lastCode(to: string): string {
  const email = [...sent].reverse().find((e) => e.to === to && /\b\d{6}\b/.test(e.text));
  if (!email) throw new Error(`no code emailed to ${to}`);
  return email.text.match(/\b(\d{6})\b/)![1];
}
const emailsTo = (to: string) => sent.filter((e) => e.to === to);

/**
 * Stand-in for the Have I Been Pwned range API: answers with the hash suffixes of these "breached" passwords, the
 * same way the real API does (it only ever receives the first 5 characters of the SHA-1 hash).
 */
const BREACHED = ["password1234", "correct horse battery staple"];
const pwnedRequests: string[] = [];
const realFetch = globalThis.fetch;
vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const href = String(input instanceof Request ? input.url : input);
  const m = href.match(/^https:\/\/api\.pwnedpasswords\.com\/range\/([0-9A-F]{5})$/);
  if (!m) return realFetch(input, init);
  pwnedRequests.push(m[1]);
  const lines = BREACHED.map((p) => createHash("sha1").update(p).digest("hex").toUpperCase())
    .filter((h) => h.startsWith(m[1]))
    .map((h) => `${h.slice(5)}:42`);
  return new Response([...lines, "0000000000000000000000000000000000A:0"].join("\r\n"), { status: 200 });
});

/** Google profiles the stub provider returns, by the id token the test "receives" from Google. */
const googleProfiles: Record<string, { id: string; email: string; emailVerified: boolean; name: string; image?: string }> = {};

/** The error code Better Auth gives for a failed call (thrown as an APIError). */
async function errorCode(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const body = (e as { body?: { code?: string; message?: string } }).body;
    return body?.code ?? body?.message ?? String(e);
  }
  return "no error";
}

describe.skipIf(!url)("sign-in (integration)", () => {
  let pool: typeof import("@/lib/db/pool");
  let store: typeof import("@/lib/db/store");
  let session: typeof import("@/lib/session");
  let auth: ReturnType<typeof import("@/lib/auth/server").createAuth>;
  let pg: Pool;
  let legacyId: string;
  let legacyChat: string;

  /** Session cookie header from a Better Auth response's Set-Cookie headers. */
  const cookieOf = (headers: Headers) =>
    headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .filter((c) => c.includes("session_token") && !c.endsWith("="))
      .join("; ");
  const userIdOf = async (cookie: string) => (await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? null;
  const signIn = (email: string, password: string) => auth.api.signInEmail({ body: { email, password }, returnHeaders: true });
  const google = (token: string) =>
    auth.api.signInSocial({ body: { provider: "google", idToken: { token, accessToken: `access-${token}` } }, returnHeaders: true });
  /** The user a Google sign-in landed on. */
  const googleUser = async (token: string) => {
    const { response } = await google(token);
    return "user" in response ? response.user.id : null;
  };
  const accounts = async (userId: string) =>
    (await pg.query<{ provider_id: string }>("SELECT provider_id FROM auth_accounts WHERE user_id = $1 ORDER BY provider_id", [userId])).rows.map((r) => r.provider_id);

  beforeAll(async () => {
    // Its own database next to TEST_DATABASE_URL's, so it can run alongside tests/db.integration.test.ts.
    const authUrl = new URL(url!);
    authUrl.pathname += "_auth";
    const admin = new Pool({ connectionString: url });
    await admin.query(`CREATE DATABASE "${authUrl.pathname.slice(1)}"`).catch(() => {}); // already exists
    await admin.end();
    pg = new Pool({ connectionString: authUrl.toString() });
    await pg.query(
      "DROP TABLE IF EXISTS daily_maps, audit_log, site_feedback, repo_feedback, spend_alerts, repo_answers, jobs, repo_analyses, repos, llm_calls, share_links, auth_verifications, auth_accounts, auth_sessions, generation_events, feedback, diagrams, versions, conversations, users, schema_migrations CASCADE",
    );
    // The database as it was before sign-in: migrations 001-007 and a user from the old email-only sign-in.
    const { MIGRATIONS } = await import("@/lib/db/migrations");
    await pg.query("CREATE TABLE schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    for (const m of MIGRATIONS.filter((m) => m.id < "008")) {
      await pg.query(m.sql);
      await pg.query("INSERT INTO schema_migrations (id) VALUES ($1)", [m.id]);
    }
    legacyId = (await pg.query<{ id: string }>("INSERT INTO users (email, name) VALUES ('old@example.com', NULL) RETURNING id")).rows[0].id;
    legacyChat = (await pg.query<{ id: string }>("INSERT INTO conversations (user_id, title) VALUES ($1, 'Cab booking') RETURNING id", [legacyId])).rows[0].id;

    process.env.DATABASE_URL = authUrl.toString();
    pool = await import("@/lib/db/pool");
    store = await import("@/lib/db/store");
    session = await import("@/lib/session");
    const { createAuth } = await import("@/lib/auth/server");
    auth = createAuth(await pool.db(), {
      socialProviders: {
        google: {
          clientId: "test-client",
          clientSecret: "test-secret",
          verifyIdToken: async () => true,
          getUserInfo: async (tokens) => {
            const p = googleProfiles[tokens.idToken ?? ""];
            if (!p) return null;
            // Better Auth keys the Google account on the profile's "sub".
            const data = { sub: p.id, email: p.email, email_verified: p.emailVerified, name: p.name, picture: p.image } as unknown as GoogleProfile;
            return { user: { email: p.email, emailVerified: p.emailVerified, name: p.name, image: p.image }, data };
          },
        },
      },
    });
  });
  afterAll(async () => {
    await pg?.end();
    await pool?.closeDb();
    delete process.env.DATABASE_URL;
  });

  it("migration keeps existing users, their ids and chats, and marks them verified", async () => {
    const { rows } = await pg.query("SELECT id, name, email_verified FROM users WHERE email = 'old@example.com'");
    expect(rows).toEqual([{ id: legacyId, name: "old", email_verified: true }]);
    expect((await store.listConversations(legacyId)).map((c) => c.id)).toEqual([legacyChat]);
  });

  it("signs up with a password, needs the emailed code, then signs in", async () => {
    const email = "new@example.com";
    const res = await auth.api.signUpEmail({ body: { name: "New Person", email, password: "correct horse 1" } });
    expect(res.token).toBeNull(); // no session until the email is verified
    const first = lastCode(email);
    expect(emailsTo(email)[0].subject).toMatch(/verify/i);

    // Signing in before verifying is refused; a fresh code is sent only when the page asks. The old code stops working.
    expect(await errorCode(signIn(email, "correct horse 1"))).toBe("EMAIL_NOT_VERIFIED");
    expect(emailsTo(email)).toHaveLength(1);
    await auth.api.sendVerificationOTP({ body: { email, type: "email-verification" } });
    const second = lastCode(email);
    expect(second).not.toBe(first);
    expect(await errorCode(auth.api.verifyEmailOTP({ body: { email, otp: first } }))).toBe("INVALID_OTP");

    // The right code verifies the email and signs the user in.
    const verified = await auth.api.verifyEmailOTP({ body: { email, otp: second }, returnHeaders: true });
    const userId = verified.response.user.id;
    expect(await userIdOf(cookieOf(verified.headers))).toBe(userId);
    expect(await accounts(userId)).toEqual(["credential"]);

    // Password sign-in works now, and the app's own session lookup sees the same user.
    const signedIn = await signIn(email, "correct horse 1");
    const req = new Request("http://localhost/api/conversations", { headers: { cookie: cookieOf(signedIn.headers) } });
    expect(await session.currentUserId(req)).toBe(userId);
    expect(await errorCode(signIn(email, "wrong password 1"))).toBe("INVALID_EMAIL_OR_PASSWORD");
  });

  it("asks for at least 12 characters and rejects passwords from known breaches, sending only a hash prefix", async () => {
    expect(await errorCode(auth.api.signUpEmail({ body: { name: "S", email: "short@example.com", password: "elevenchars" } }))).toBe("PASSWORD_TOO_SHORT");
    expect(await errorCode(auth.api.signUpEmail({ body: { name: "B", email: "breach@example.com", password: "password1234" } }))).toBe("PASSWORD_COMPROMISED");
    expect((await pg.query("SELECT 1 FROM users WHERE email IN ('short@example.com', 'breach@example.com')")).rowCount).toBe(0);
    // A long passphrase with no digits or symbols is fine.
    await auth.api.signUpEmail({ body: { name: "P", email: "phrase@example.com", password: "purple elephants dance quietly" } });
    expect((await pg.query("SELECT 1 FROM users WHERE email = 'phrase@example.com'")).rowCount).toBe(1);
    expect(pwnedRequests.every((r) => r.length === 5)).toBe(true);
  });

  it("locks a code after 5 wrong guesses, even if the right code comes next", async () => {
    const email = "guess@example.com";
    await auth.api.signUpEmail({ body: { name: "G", email, password: "correct horse 2" } });
    const code = lastCode(email);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect(await errorCode(auth.api.verifyEmailOTP({ body: { email, otp: wrong } }))).toBe("INVALID_OTP");
    expect(await errorCode(auth.api.verifyEmailOTP({ body: { email, otp: code } }))).toBe("TOO_MANY_ATTEMPTS");
  });

  it("never says an email is registered: signing up again only emails the owner", async () => {
    const before = (await pg.query("SELECT count(*)::int AS n FROM users")).rows[0].n;
    const res = await auth.api.signUpEmail({ body: { name: "Someone", email: "old@example.com", password: "attacker pass 1" } });
    expect(res.token).toBeNull();
    expect((await pg.query("SELECT count(*)::int AS n FROM users")).rows[0].n).toBe(before);
    expect(await accounts(legacyId)).toEqual([]); // no password was set on the existing account
    expect(emailsTo("old@example.com").map((e) => e.subject)).toEqual(["You already have a Schemata account"]);
  });

  it("links Google to an existing user with the same verified email, keeping their chats", async () => {
    googleProfiles["g-old"] = { id: "google-old", email: "old@example.com", emailVerified: true, name: "Old User", image: "https://img.test/old.png" };
    const res = await google("g-old");
    expect(await userIdOf(cookieOf(res.headers))).toBe(legacyId);
    expect(await accounts(legacyId)).toEqual(["google"]);
    expect((await store.listConversations(legacyId)).map((c) => c.id)).toEqual([legacyChat]);
    // The user had no picture, so Google's is used; their name (set by the migration) is left alone.
    expect((await pg.query("SELECT name, image FROM users WHERE id = $1", [legacyId])).rows[0]).toEqual({ name: "old", image: "https://img.test/old.png" });
    // The next Google sign-in reuses the link.
    expect(await googleUser("g-old")).toBe(legacyId);
  });

  it("keeps a user's own name and picture when Google is linked", async () => {
    const id = (
      await pg.query<{ id: string }>(
        "INSERT INTO users (email, name, image, email_verified) VALUES ('pic@example.com', 'My Name', 'https://img.test/mine.png', true) RETURNING id",
      )
    ).rows[0].id;
    googleProfiles["g-pic"] = { id: "google-pic", email: "pic@example.com", emailVerified: true, name: "Google Name", image: "https://img.test/google.png" };
    expect(await googleUser("g-pic")).toBe(id);
    expect((await pg.query("SELECT name, image FROM users WHERE id = $1", [id])).rows[0]).toEqual({ name: "My Name", image: "https://img.test/mine.png" });
  });

  it("stores Google tokens encrypted, and doesn't keep the id token", async () => {
    const { rows } = await pg.query("SELECT access_token, id_token FROM auth_accounts WHERE provider_id = 'google' AND user_id = $1", [legacyId]);
    expect(rows).toHaveLength(1);
    expect(rows[0].access_token).toBeTruthy();
    expect(rows[0].access_token).not.toContain("access-g-old");
    expect(rows[0].id_token).toBeNull();
  });

  it("lets an existing user without a password set one with an emailed code, then sign in", async () => {
    const email = "old@example.com";
    expect(await errorCode(signIn(email, "brand new pass"))).toBe("INVALID_EMAIL_OR_PASSWORD");
    await auth.api.requestPasswordResetEmailOTP({ body: { email } });
    expect(sent.at(-1)!.subject).toMatch(/reset/i);
    await auth.api.resetPasswordEmailOTP({ body: { email, otp: lastCode(email), password: "brand new pass" } });
    const res = await signIn(email, "brand new pass");
    expect(res.response.user.id).toBe(legacyId);
    expect(await accounts(legacyId)).toEqual(["credential", "google"]);
  });

  it("rejects a breached password on reset and keeps the code usable for a better one", async () => {
    const email = "old@example.com";
    await auth.api.requestPasswordResetEmailOTP({ body: { email } });
    const otp = lastCode(email);
    expect(await errorCode(auth.api.resetPasswordEmailOTP({ body: { email, otp, password: "correct horse battery staple" } }))).toBe("PASSWORD_COMPROMISED");
    await auth.api.resetPasswordEmailOTP({ body: { email, otp, password: "brand new pass" } });
    expect((await signIn(email, "brand new pass")).response.user.id).toBe(legacyId);
  });

  it("signs everyone out of an account when its password is reset", async () => {
    const email = "old@example.com";
    const cookie = cookieOf((await signIn(email, "brand new pass")).headers);
    expect(await userIdOf(cookie)).toBe(legacyId);
    await auth.api.requestPasswordResetEmailOTP({ body: { email } });
    await auth.api.resetPasswordEmailOTP({ body: { email, otp: lastCode(email), password: "another pass 9" } });
    expect(await userIdOf(cookie)).toBeNull();
  });

  it("won't hand a Google sign-in to someone who registered that email without confirming it", async () => {
    // An attacker signs up with the victim's address and a password, but can't confirm the email.
    const email = "victim@example.com";
    await auth.api.signUpEmail({ body: { name: "Attacker", email, password: "attacker pass 2" } });
    const squatter = (await pg.query<{ id: string }>("SELECT id FROM users WHERE email = $1", [email])).rows[0].id;

    // The victim's Google sign-in is not linked into that account.
    googleProfiles["g-victim"] = { id: "google-victim", email, emailVerified: true, name: "Victim" };
    expect(await errorCode(google("g-victim"))).toBe("OAUTH_LINK_ERROR");
    expect(await accounts(squatter)).toEqual(["credential"]);

    // The victim proves the email with a reset code: the attacker's password stops working, then Google links.
    await auth.api.requestPasswordResetEmailOTP({ body: { email } });
    await auth.api.resetPasswordEmailOTP({ body: { email, otp: lastCode(email), password: "victim pass 77" } });
    expect(await errorCode(signIn(email, "attacker pass 2"))).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(await googleUser("g-victim")).toBe(squatter);
  });

  it("doesn't link when Google hasn't verified the email, and creates new Google users as verified", async () => {
    googleProfiles["g-unverified"] = { id: "google-unv", email: "new@example.com", emailVerified: false, name: "X" };
    expect(await errorCode(google("g-unverified"))).toBe("OAUTH_LINK_ERROR");

    googleProfiles["g-fresh"] = { id: "google-fresh", email: "fresh@example.com", emailVerified: true, name: "Fresh" };
    const { rows } = await pg.query("SELECT email_verified, name FROM users WHERE id = $1", [await googleUser("g-fresh")]);
    expect(rows).toEqual([{ email_verified: true, name: "Fresh" }]);
  });

  it("never makes an account from an email Google or GitHub hasn't confirmed, and ignores unconfirmed sessions", async () => {
    googleProfiles["g-nobody"] = { id: "google-nobody", email: "nobody-yet@example.com", emailVerified: false, name: "X" };
    expect(await errorCode(google("g-nobody"))).not.toBe("no error");
    expect((await pg.query("SELECT 1 FROM users WHERE email = 'nobody-yet@example.com'")).rowCount).toBe(0);

    googleProfiles["g-later"] = { id: "google-later", email: "later@example.com", emailVerified: true, name: "Later" };
    const cookie = cookieOf((await google("g-later")).headers);
    const me = () => session.currentUser(new Request("http://localhost/", { headers: { cookie } }));
    expect((await me())?.email).toBe("later@example.com");
    await pg.query("UPDATE users SET email_verified = false WHERE email = 'later@example.com'");
    expect(await me()).toBeNull();
  });

  it("rate-limits sign-in per visitor IP (from X-Real-IP), not for everyone together", async () => {
    const { createAuth } = await import("@/lib/auth/server");
    const limited = createAuth(await pool.db(), { rateLimit: true });
    const attempt = (ip: string) =>
      limited.handler(
        new Request("http://localhost:3000/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-real-ip": ip },
          body: JSON.stringify({ email: "nobody@example.com", password: "not the password" }),
        }),
      );
    const first: number[] = [];
    for (let i = 0; i < 6; i++) first.push((await attempt("203.0.113.7")).status);
    expect(first.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(first[5]).toBe(429);
    // Another visitor is unaffected.
    expect((await attempt("198.51.100.20")).status).toBe(401);
  });

  it("switches off the endpoints we don't use", async () => {
    const post = (path: string, body: unknown) =>
      auth.handler(
        new Request(`http://localhost:3000/api/auth${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify(body),
        }),
      );
    expect((await post("/sign-in/email-otp", { email: "old@example.com", otp: "123456" })).status).toBe(404);
    expect((await post("/request-password-reset", { email: "old@example.com" })).status).toBe(404);
    // A used endpoint still answers through the same handler.
    expect((await post("/sign-in/email", { email: "old@example.com", password: "another pass 9" })).status).toBe(200);
  });
});
