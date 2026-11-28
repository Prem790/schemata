import { NextResponse } from "next/server";
import { dbEnabled } from "@/lib/db/pool";
import * as store from "@/lib/db/store";
import { userIdFromRequest } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

async function guard(req: Request, ctx: Ctx): Promise<{ userId: string; id: string } | Response> {
  if (!dbEnabled()) return fail(404, "history_disabled", "Saving is off on this server.");
  const userId = userIdFromRequest(req);
  if (!userId) return fail(401, "not_signed_in", "Sign in first.");
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "conversation_not_found", "No such conversation.");
  return { userId, id };
}

/** GET /api/conversations/:id: every version of the chat with its spec and diagrams. */
export async function GET(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g instanceof Response) return g;
  try {
    const conversation = await store.getConversation(g.userId, g.id);
    return conversation ? NextResponse.json({ conversation }) : fail(404, "conversation_not_found", "No such conversation.");
  } catch (err) {
    console.error("[conversation] load failed:", (err as Error).message);
    return fail(503, "db_unavailable", "Database unavailable.");
  }
}

/** DELETE /api/conversations/:id: hides the chat (soft delete; the data is kept for training). */
export async function DELETE(req: Request, ctx: Ctx) {
  const g = await guard(req, ctx);
  if (g instanceof Response) return g;
  try {
    return (await store.deleteConversation(g.userId, g.id)) ? NextResponse.json({ ok: true }) : fail(404, "conversation_not_found", "No such conversation.");
  } catch (err) {
    console.error("[conversation] delete failed:", (err as Error).message);
    return fail(503, "db_unavailable", "Database unavailable.");
  }
}
