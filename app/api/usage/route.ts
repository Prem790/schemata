import { NextResponse } from "next/server";
import { dbEnabled } from "@/lib/db/pool";
import { userUsage } from "@/lib/db/rateLimit";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/** GET /api/usage: designs the signed-in user has left in the last 24 hours. { limit, used, remaining } (limit 0: none). */
export async function GET(req: Request) {
  if (!dbEnabled()) return NextResponse.json({ limit: 0, used: 0, remaining: 0 }, { headers: noStore });
  const userId = await currentUserId(req);
  if (!userId) return NextResponse.json({ error: { code: "not_signed_in", message: "Sign in first." } }, { status: 401 });
  try {
    return NextResponse.json(await userUsage(userId), { headers: noStore });
  } catch (err) {
    console.error("[usage] lookup failed:", (err as Error).message);
    return NextResponse.json({ error: { code: "db_unavailable", message: "Database unavailable." } }, { status: 503 });
  }
}
