import { NextResponse } from "next/server";
import { enabledSocialProviders } from "@/lib/auth/server";
import { dbEnabled } from "@/lib/db/pool";
import { emailConfigured } from "@/lib/email/send";
import { currentUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/session: who is signed in, whether chats are saved on this server, and which sign-in buttons to show.
 * { user: {id,email,name,image} | null, historyEnabled, providers: ("google" | "github")[], emailCodesInLog }
 * emailCodesInLog: development without email set up, where sign-in codes are printed in the server log.
 * Signing in and out happens under /api/auth (Better Auth).
 */
export async function GET(req: Request) {
  if (!dbEnabled()) return NextResponse.json({ user: null, historyEnabled: false, providers: [] });
  return NextResponse.json({
    user: await currentUser(req),
    historyEnabled: true,
    providers: enabledSocialProviders(),
    emailCodesInLog: !emailConfigured() && process.env.NODE_ENV !== "production",
  }, { headers: { 'Cache-Control': 'private, max-age=0, must-revalidate', Vary: 'Cookie' } });
}
