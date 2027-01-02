import { betterAuth, type BetterAuthOptions } from "better-auth";
import { emailOTP, haveIBeenPwned } from "better-auth/plugins";
import type { Pool } from "pg";
import { captureServer } from "@/lib/analytics/server";
import { config } from "@/lib/config";
import { recordAction } from "@/lib/db/audit";
import { clientNetwork } from "@/lib/http/clientIp";
import { network } from "@/lib/http/network";
import { db, dbEnabled } from "@/lib/db/pool";
import { sendEmail, sendEmailLater } from "@/lib/email/send";
import { codeEmail, existingAccountEmail } from "@/lib/email/templates";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./rules";

/** How long an emailed code works, and how many wrong guesses lock it. */
export const CODE_MINUTES = 10;
export const CODE_ATTEMPTS = 5;

/**
 * Endpoints we don't use. Each is another way in, so it is switched off: sign-in by emailed code only (we sign in
 * with a password, Google or GitHub), email-link verification and reset (we use codes), and changing email.
 */
const DISABLED_PATHS = [
  "/sign-in/email-otp",
  "/forget-password/email-otp",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
  "/send-verification-email",
  "/verify-email",
  "/request-password-reset",
  "/reset-password",
  "/change-email",
];

/**
 * Better Auth on our own Postgres. It uses the existing users table (so user ids, and every chat attached to them,
 * stay the same) and keeps its sessions, sign-in methods and short-lived codes in auth_* tables (migration 008).
 *
 * Accounts are matched by email: a Google or GitHub sign-in whose email the provider has verified is linked to the
 * user with that email, provided that user's own email is verified too. That second rule (Better Auth's default)
 * stops someone who signed up with your address, and never confirmed it, from catching your Google sign-in.
 *
 * Tests may pass `overrides`: a stub `socialProviders`, and `rateLimit` to turn the limits on outside production.
 * The app never does.
 */
/**
 * Who just linked Google or GitHub in the current sign-in request, keyed by Better Auth's per-request context. Read
 * by the user-update hook below, which runs later in the same request.
 */
const linkedInRequest = new WeakMap<object, string>();

export function createAuth(pool: Pool, overrides?: { socialProviders?: BetterAuthOptions["socialProviders"]; rateLimit?: boolean }) {
  const appUrl = config.appUrl;
  return betterAuth({
    appName: "Schemata",
    baseURL: appUrl,
    basePath: "/api/auth",
    secret: config.sessionSecret,
    trustedOrigins: [appUrl],
    database: pool,

    // Our table and column names (snake_case); Better Auth's own names are on the left.
    user: {
      modelName: "users",
      fields: { emailVerified: "email_verified", createdAt: "created_at", updatedAt: "updated_at" },
      // Google and GitHub must have confirmed the email. Without this, someone could make an account with another
      // person's address, and still be able to sign in to it after that person starts using it.
      validateUserInfo: ({ user, source }) => (source.method === "oauth" && !user.emailVerified ? { error: "account_not_linked" } : undefined),
    },
    session: {
      modelName: "auth_sessions",
      fields: {
        userId: "user_id",
        expiresAt: "expires_at",
        ipAddress: "ip_address",
        userAgent: "user_agent",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24, // extended at most once a day while in use
    },
    account: {
      modelName: "auth_accounts",
      fields: {
        userId: "user_id",
        providerId: "provider_id",
        accountId: "account_id",
        accessToken: "access_token",
        refreshToken: "refresh_token",
        idToken: "id_token",
        accessTokenExpiresAt: "access_token_expires_at",
        refreshTokenExpiresAt: "refresh_token_expires_at",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
      // Link only when the provider says the email is verified (no provider is trusted blindly).
      // On linking, Better Auth copies the provider's name and picture onto the user; the hook below keeps the user's
      // own name and keeps their picture if they already have one, so only a missing picture is filled in.
      accountLinking: { enabled: true, updateUserInfoOnLink: true },
      // Google/GitHub access and refresh tokens are stored encrypted with SESSION_SECRET (nothing uses them yet).
      encryptOAuthTokens: true,
    },
    databaseHooks: {
      // Google's id_token (a signed copy of the user's name and email) isn't covered by encryptOAuthTokens, and
      // nothing reads it after sign-in, so it isn't stored at all.
      account: {
        create: {
          before: async (account) => ({ data: { ...account, idToken: null } }),
          after: async (account, ctx) => {
            if (ctx && account.providerId !== "credential") linkedInRequest.set(ctx, account.userId);
          },
        },
        update: { before: async (account) => ("idToken" in account ? { data: { ...account, idToken: null } } : undefined) },
      },
      // A Google or GitHub account was just linked to an existing user: never change their name, and use the
      // provider's picture only when they have none.
      // Every way of signing in makes a session: a password, a confirmed code, Google or GitHub.
      session: {
        create: {
          after: async (session, ctx) => {
            const path = ctx?.path ?? "";
            const provider = (ctx?.params as { id?: string } | undefined)?.id;
            const how = path.includes("callback") ? (provider ?? "social") : path.includes("verify-email") ? "confirmed email" : "password";
            await recordAction("signed_in", { userId: session.userId, ip: session.ipAddress ? network(session.ipAddress) : null, detail: how });
          },
        },
      },
      user: {
        // Product analytics: a new account, and how it was made (email, google or github).
        create: {
          after: async (user, ctx) => {
            const path = ctx?.path ?? "";
            const provider = (ctx?.params as { id?: string } | undefined)?.id;
            await recordAction("account_created", { userId: user.id, email: user.email, detail: path.includes("callback") ? (provider ?? "social") : "email" });
            captureServer("user_signed_up", user.id, { method: path.includes("callback") ? (provider ?? "social") : "email" });
          },
        },
        update: {
          before: async (data, ctx) => {
            const userId = ctx ? linkedInRequest.get(ctx) : undefined;
            if (!userId) return;
            const { rows } = await pool.query<{ name: string; image: string | null }>("SELECT name, image FROM users WHERE id = $1", [userId]);
            if (!rows[0]) return;
            return { data: { ...data, name: rows[0].name, image: rows[0].image ?? data.image ?? null } };
          },
        },
      },
    },
    verification: {
      modelName: "auth_verifications",
      fields: { expiresAt: "expires_at", createdAt: "created_at", updatedAt: "updated_at" },
    },
    advanced: {
      database: { generateId: "uuid" },
      cookiePrefix: "schemata",
      // The visitor's IP, for per-IP rate limits and the session record. Caddy sets X-Real-IP from the connection
      // itself (deploy/Caddyfile), overwriting anything the client sent; the app port is not reachable except
      // through Caddy. X-Forwarded-For is the fallback (one address only, as Better Auth won't guess from a chain).
      ipAddress: { ipAddressHeaders: ["x-real-ip", "x-forwarded-for"] },
    },

    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      // A reset signs the user out everywhere, so whoever knew the old password is cut off.
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }, request) => {
        await recordAction("password_reset", { userId: user.id, email: user.email, ip: request ? clientNetwork(request) : null });
      },
      // Sign-up never says whether an email is registered; the owner of the address is told by email instead.
      onExistingUserSignUp: async ({ user }) => {
        await sendEmail(existingAccountEmail(user.email, appUrl));
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // Signing in before verifying doesn't send a code by itself: the page asks for one, which is limited per address.
      sendOnSignIn: false,
      autoSignInAfterVerification: true,
    },
    socialProviders: overrides?.socialProviders ?? {
      // Redirect flow only: the token-in-the-request-body sign-in (One Tap style) is not used, so it is off.
      ...(config.google ? { google: { ...config.google, prompt: "select_account" as const, disableIdTokenSignIn: true } } : {}),
      ...(config.github ? { github: config.github } : {}),
    },
    plugins: [
      // Reject passwords found in known data breaches when one is set (sign-up, reset). Only the first 5 characters
      // of the password's SHA-1 hash go to api.pwnedpasswords.com. On a reset the code is checked first, so this
      // can't be used to probe someone's account, and a rejected password leaves the code usable.
      haveIBeenPwned({
        customPasswordCompromisedMessage: "This password has appeared in a data breach. Please choose a different one.",
      }),
      // 6-digit codes by email for verifying a new account and for resetting a password.
      emailOTP({
        otpLength: 6,
        expiresIn: CODE_MINUTES * 60,
        allowedAttempts: CODE_ATTEMPTS,
        storeOTP: "hashed",
        // Codes replace the default verification links.
        overrideDefaultEmailVerification: true,
        // Codes never create accounts; sign-up goes through the password form or Google/GitHub.
        disableSignUp: true,
        // Asking for a code answers before the email goes out: waiting for it (or saying it failed) only when the
        // account exists would show that it does. Sign-up emails every address, so there the page can wait.
        sendVerificationOTP: async ({ email, otp, type }, ctx) => {
          const message = codeEmail(email, otp, type, CODE_MINUTES);
          if (ctx?.request?.url.endsWith("/sign-up/email")) await sendEmail(message);
          else sendEmailLater(message);
        },
      }),
    ],
    disabledPaths: DISABLED_PATHS,

    // Per-IP limits on sign-in endpoints (memory store: one app server). The code endpoints have their own limit
    // of 3 per minute from the plugin.
    rateLimit: {
      enabled: overrides?.rateLimit ?? process.env.NODE_ENV === "production",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
        "/sign-in/social": { window: 60, max: 10 },
      },
    },
    // OAuth errors (cancelled, account not linked…) come back to the sign-in page as ?error=<code>.
    onAPIError: { errorURL: `${appUrl}/login` },
  });
}

export type Auth = ReturnType<typeof createAuth>;

const g = globalThis as unknown as { __auth?: Auth };

/** The app's Better Auth instance, created once the database is migrated. Requires DATABASE_URL. */
export async function getAuth(): Promise<Auth> {
  if (!dbEnabled()) throw new Error("Sign-in needs a database (DATABASE_URL is not set).");
  const pool = await db();
  g.__auth ??= createAuth(pool);
  return g.__auth;
}

/** Which sign-in methods are configured (the sign-in page shows only these buttons). */
export function enabledSocialProviders(): ("google" | "github")[] {
  return [...(config.google ? (["google"] as const) : []), ...(config.github ? (["github"] as const) : [])];
}
