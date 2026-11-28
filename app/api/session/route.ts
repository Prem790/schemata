import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { dbEnabled } from "@/lib/db/pool";
import * as store from "@/lib/db/store";
import { SessionRequest } from "@/lib/schemas";
import { SESSION_COOKIE, sessionCookieOptions, signSession, userIdFromRequest } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/session: who is signed in. { user: {id,email,name} | null, historyEnabled } */
export async function GET(req: Request) {
  if (!dbEnabled()) return NextResponse.json({ user: null, historyEnabled: false });
  const userId = userIdFromRequest(req);
  try {
    const user = userId ? await store.getUser(userId) : null;
    return NextResponse.json({ user, historyEnabled: true });
  } catch (err) {
    console.error("[session] lookup failed:", (err as Error).message);
    return NextResponse.json({ user: null, historyEnabled: true, error: "Database unavailable." }, { status: 503 });
  }
}

/** POST /api/session { email, name? }: sign in (creates the user on first visit). */
export async function POST(req: Request) {
  if (!dbEnabled()) return NextResponse.json({ error: { code: "history_disabled", message: "Saving is off on this server." } }, { status: 400 });
  const parsed = SessionRequest.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: { code: "invalid_request", message: parsed.error.issues[0]?.message ?? "Invalid request." } }, { status: 400 });
  }
  try {
    void config.sessionSecret; // throws with a clear message if SESSION_SECRET is missing in production
  } catch (err) {
    console.error("[session]", (err as Error).message);
    return NextResponse.json({ error: { code: "server_misconfigured", message: (err as Error).message } }, { status: 500 });
  }
  try {
    const user = await store.upsertUser(parsed.data.email, parsed.data.name);
    const res = NextResponse.json({ user, historyEnabled: true });
    res.cookies.set(SESSION_COOKIE, signSession(user.id), sessionCookieOptions());
    return res;
  } catch (err) {
    console.error("[session] sign-in failed:", (err as Error).message);
    return NextResponse.json({ error: { code: "db_unavailable", message: "Database unavailable. Try again shortly." } }, { status: 503 });
  }
}

/** DELETE /api/session: sign out. */
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
  return res;
}
