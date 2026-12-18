import { getSessionCookie } from "better-auth/cookies";
import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { Landing } from "@/components/landing/Landing";
import { dbEnabled } from "@/lib/db/pool";
import { currentUser } from "@/lib/session";

// Decided per request (who is signed in), never at build time. The Docker build has no DATABASE_URL, so a build-time
// render would bake in "no database → open the app" and every visitor would get the app instead of the landing page.
export const dynamic = "force-dynamic";

/**
 * Home: the app for signed-in people, the landing page for everyone else.
 * Visitors without a session cookie get the landing page with no database call. A cookie is checked against the
 * database, so an expired or signed-out session (a cookie left behind) also gets the landing page, not the app.
 * Without a database there are no accounts, so the app opens directly.
 */
export default async function Home() {
  const h = await headers();
  if (!dbEnabled()) return <AppShell />;
  if (getSessionCookie(h, { cookiePrefix: "schemata" }) && (await currentUser(new Request("http://localhost/", { headers: h })))) {
    return <AppShell />;
  }
  return <Landing />;
}
