import { NextResponse } from "next/server";
import { dbEnabled } from "@/lib/db/pool";
import { listUserRepos } from "@/lib/db/repos";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/** GET /api/repos/mine: repositories the signed-in user mapped or asked about, most recent first. */
export async function GET(req: Request) {
  if (!dbEnabled()) return NextResponse.json({ repos: [] }, { headers: noStore });
  const userId = await currentUserId(req);
  if (!userId) return NextResponse.json({ error: { code: "not_signed_in", message: "Sign in first." } }, { status: 401, headers: noStore });
  try {
    return NextResponse.json({ repos: await listUserRepos(userId) }, { headers: noStore });
  } catch (err) {
    console.error("[repos] list failed:", (err as Error).message);
    return NextResponse.json({ error: { code: "db_unavailable", message: "Database unavailable." } }, { status: 503, headers: noStore });
  }
}
