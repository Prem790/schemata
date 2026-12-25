import { readJson } from "@/lib/http/json";
import { NextResponse } from "next/server";
import { dbEnabled } from "@/lib/db/pool";
import * as store from "@/lib/db/store";
import { FeedbackRequest } from "@/lib/schemas";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/** POST /api/feedback { diagram_id, rating: 1 | -1, tags?, comment? }: rate a diagram in one of your chats. */
export async function POST(req: Request) {
  if (!dbEnabled()) return fail(400, "history_disabled", "Saving is off on this server.");
  const userId = await currentUserId(req);
  if (!userId) return fail(401, "not_signed_in", "Sign in to give feedback.");
  const json = await readJson(req);
  if (json.tooLarge) return fail(413, "body_too_large", "Request body exceeds 8 KB.");
  const parsed = FeedbackRequest.safeParse(json.value);
  if (!parsed.success) return fail(400, "invalid_request", parsed.error.issues[0]?.message ?? "Invalid request.");
  const { diagram_id, rating, tags, comment } = parsed.data;
  try {
    const ok = await store.setFeedback(userId, diagram_id, { rating, tags, comment: comment ?? null });
    // Not found can also mean the diagram is still being saved; the UI retries once.
    return ok ? NextResponse.json({ ok: true }) : fail(404, "diagram_not_found", "Diagram not found in your chats.");
  } catch (err) {
    console.error("[feedback] save failed:", (err as Error).message);
    return fail(503, "db_unavailable", "Database unavailable.");
  }
}

/** DELETE /api/feedback?diagram_id=…: remove your rating. */
export async function DELETE(req: Request) {
  if (!dbEnabled()) return fail(400, "history_disabled", "Saving is off on this server.");
  const userId = await currentUserId(req);
  if (!userId) return fail(401, "not_signed_in", "Sign in first.");
  const id = new URL(req.url).searchParams.get("diagram_id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail(400, "invalid_request", "diagram_id must be a UUID.");
  try {
    await store.deleteFeedback(userId, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[feedback] delete failed:", (err as Error).message);
    return fail(503, "db_unavailable", "Database unavailable.");
  }
}
