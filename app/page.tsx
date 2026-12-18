import { getSessionCookie } from "better-auth/cookies";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Landing } from "@/components/landing/Landing";
import { config } from "@/lib/config";
import { dbEnabled } from "@/lib/db/pool";
import { currentUser } from "@/lib/session";

// Decided per request (who is signed in), never at build time.
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Home: always the landing page, signed in or not. The app itself lives at /chat.
 * Signed-in visitors see "Go to chats" instead of "Log in / Sign up". Visitors without a session cookie need no
 * database call; a cookie is checked against the database, so a leftover one counts as signed out.
 */
export default async function Home({ searchParams }: Props) {
  // Chats used to open at /?c=<id>: keep those links working.
  const { c } = await searchParams;
  if (typeof c === "string" && c) redirect(`/chat?c=${encodeURIComponent(c)}`);

  const h = await headers();
  // No database: no accounts on this server, so the landing page just offers the app.
  if (!dbEnabled()) return <Landing account={null} accounts={false} maxTypes={config.maxDiagrams} />;
  const user = getSessionCookie(h, { cookiePrefix: "schemata" }) ? await currentUser(new Request("http://localhost/", { headers: h })) : null;
  return <Landing account={user} accounts maxTypes={config.maxDiagrams} />;
}
