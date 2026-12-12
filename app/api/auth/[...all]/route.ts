import { NextResponse } from "next/server";
import { getAuth } from "@/lib/auth/server";
import { dbEnabled } from "@/lib/db/pool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every sign-in endpoint (Better Auth, under /api/auth): email and password, codes, Google, GitHub, sign-out. */
async function handler(req: Request): Promise<Response> {
  if (!dbEnabled()) {
    return NextResponse.json({ error: { code: "history_disabled", message: "Sign-in is off on this server (no database)." } }, { status: 404 });
  }
  try {
    return await (await getAuth()).handler(req);
  } catch (err) {
    console.error("[auth]", (err as Error).message);
    return NextResponse.json({ error: { code: "auth_unavailable", message: "Sign-in is unavailable right now. Try again shortly." } }, { status: 503 });
  }
}

export { handler as GET, handler as POST };
