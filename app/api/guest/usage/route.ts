import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { dbEnabled } from "@/lib/db/pool";
import { guestUsage } from "@/lib/db/rateLimit";
import { readGuestId } from "@/lib/guest/cookie";
import { GUEST_MAX_DIAGRAMS } from "@/lib/guest/state";
import { clientNetwork, currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/guest/usage: what a visitor without an account can do right now.
 * { guestMode: false } when there are no accounts on this server (no database) or the visitor is signed in;
 * otherwise { guestMode: true, limit, remaining, resetInSec, maxDiagrams, turnstileSiteKey }.
 */
export async function GET(req: Request) {
  if (!dbEnabled() || (await currentUserId(req))) {
    return NextResponse.json({ guestMode: false }, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const usage = await guestUsage(readGuestId(req), clientNetwork(req));
    return NextResponse.json(
      {
        guestMode: true,
        limit: usage.limit,
        remaining: usage.remaining,
        resetInSec: usage.resetInSec,
        maxDiagrams: GUEST_MAX_DIAGRAMS,
        turnstileSiteKey: config.turnstileSiteKey ?? null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[guest] usage lookup failed:", (err as Error).message);
    return NextResponse.json(
      { error: { code: "limits_unavailable", message: "Can't check usage right now. Try again in a minute." } },
      { status: 503 },
    );
  }
}
