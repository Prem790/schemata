import { getSessionCookie } from "better-auth/cookies";
import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { Landing } from "@/components/landing/Landing";
import { dbEnabled } from "@/lib/db/pool";
import { currentUser } from "@/lib/session";

/**
 * Home: the app for signed-in people, the landing page for everyone else.
 * Visitors without a session cookie get the landing page with no database call. A cookie is checked against the
 * database, so an expired or signed-out session (a cookie left behind) also gets the landing page, not the app.
 * Without a database there are no accounts, so the app opens directly.
 */
export default async function Home() {
  if (!dbEnabled()) return <AppShell />;
  const h = await headers();
  if (getSessionCookie(h, { cookiePrefix: "schemata" }) && (await currentUser(new Request("http://localhost/", { headers: h })))) {
    return <AppShell />;
  }
  return <Landing />;
}
