import { NextResponse } from "next/server";
import { z } from "zod";
import { dbEnabled } from "@/lib/db/pool";
import { captureServer } from "@/lib/analytics/server";
import { importGuestChat } from "@/lib/db/guestImport";
import { readGuestId } from "@/lib/guest/cookie";
import { MAX_STATE_BYTES, MAX_STATE_CHARS, decodeGuestState } from "@/lib/guest/state";
import { readJson } from "@/lib/http/json";
import { takeImport } from "@/lib/http/visits";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ImportRequest = z.object({ guest_state: z.string().min(1).max(MAX_STATE_CHARS) });

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/**
 * POST /api/guest/import  { "guest_state": string }  →  { "conversation_id": uuid }
 * After signing in, saves the chat the visitor had as a guest to their account. Only a chat token issued by this
 * server to this browser (guest cookie) and less than a week old is accepted.
 */
export async function POST(req: Request) {
  if (!dbEnabled()) return error(400, "history_disabled", "Saving is off on this server.");
  const userId = await currentUserId(req);
  if (!userId) return error(401, "not_signed_in", "Sign in to save this chat.");

  if (!takeImport(userId).ok) return error(429, "too_many_imports", "You've saved a lot of guest chats today. Try again tomorrow.");
  const json = await readJson(req, MAX_STATE_BYTES);
  if (json.tooLarge) return error(413, "body_too_large", "This guest chat is too large to save.");
  const body = ImportRequest.safeParse(json.value);
  if (!body.success) return error(400, "invalid_request", "guest_state is required.");

  const guestId = readGuestId(req);
  const state = guestId ? decodeGuestState(body.data.guest_state, guestId) : null;
  if (!state) return error(400, "invalid_guest_state", "This guest chat can't be saved (it has expired or was changed).");

  try {
    const conversationId = await importGuestChat(userId, state);
    if (!conversationId) return error(400, "empty_guest_state", "There is nothing in this chat to save.");
    captureServer("guest_chat_saved", userId, { versions: state.versions.length });
    return NextResponse.json({ conversation_id: conversationId });
  } catch (err) {
    console.error("[guest] import failed:", (err as Error).message);
    return error(503, "database_unavailable", "The chat couldn't be saved right now. Try again in a minute.");
  }
}
