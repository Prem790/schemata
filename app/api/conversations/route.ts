import { NextResponse } from "next/server";
import { dbEnabled } from "@/lib/db/pool";
import * as store from "@/lib/db/store";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/conversations[?q=text]: the signed-in user's chats, most recent first; q searches titles and prompts. */
export async function GET(req: Request) {
  if (!dbEnabled()) return NextResponse.json({ conversations: [] });
  const userId = await currentUserId(req);
  if (!userId) return NextResponse.json({ error: { code: "not_signed_in", message: "Sign in first." } }, { status: 401 });
  try {
    return NextResponse.json({ conversations: await store.listConversations(userId, 50, new URL(req.url).searchParams.get("q")?.slice(0, 100)) });
  } catch (err) {
    console.error("[conversations] list failed:", (err as Error).message);
    return NextResponse.json({ error: { code: "db_unavailable", message: "Database unavailable." } }, { status: 503 });
  }
}
