import { captureServer, visitor } from "@/lib/analytics/server";
import { z } from "zod";
import { db, dbEnabled } from "@/lib/db/pool";
import { guestIdentity, guestCookieHeader } from "@/lib/guest/cookie";
import { takeVote } from "@/lib/http/visits";
import { clientNetwork, currentUser } from "@/lib/session";
import { mapTags } from "@/lib/feedback/tags";
import { readJson } from "@/lib/http/json";

const rating = z.union([z.literal(-1), z.literal(1)]);
const id = z.string().uuid();
const schema = z.union([
  z
    .object({
      analysisId: id,
      rating,
      tags: z.array(z.enum(mapTags)).max(mapTags.length).default([]),
      comment: z
        .string()
        .trim()
        .max(2000)
        .refine((s) => !s.includes("\0"))
        .optional(),
    })
    .strict(),
  z.object({ eventId: id, rating }).strict(),
]);
const fail = (status: number, error: string) =>
  Response.json({ error }, { status });
async function voter(req: Request) {
  const user = await currentUser(req);
  const guest = user ? null : guestIdentity(req);
  return {
    column: user ? "user_id" : "guest_id",
    id: user?.id ?? guest!.id,
    guest,
  };
}
export async function GET(req: Request) {
  if (!dbEnabled()) return fail(503, "Feedback unavailable.");
  const params = new URL(req.url).searchParams;
  const map = params.has("analysisId");
  const key = id.safeParse(params.get(map ? "analysisId" : "eventId"));
  if (!key.success) return fail(400, "Invalid target.");
  const who = await voter(req);
  const target = map ? "analysis_id" : who.guest ? "event_id" : "answer_id";
  const { rows } = await (
    await db()
  ).query(
    `SELECT rating,tags,comment FROM repo_feedback WHERE ${target}=$1 AND ${who.column}=$2`,
    [key.data, who.id],
  );
  return Response.json(rows[0] ?? null, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
export async function POST(req: Request) {
  if (!dbEnabled()) return fail(503, "Feedback unavailable.");
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return fail(400, "Expected JSON.");
  const body = await readJson(req, 16384);
  if (body.tooLarge) return fail(413, "Feedback too large.");
  const parsed = schema.safeParse(body.value);
  if (!parsed.success) return fail(400, "Invalid rating or details.");
  const v = parsed.data;
  if (process.env.NODE_ENV === "production" && !takeVote(clientNetwork(req)).ok)
    return fail(429, "That's a lot of votes. Try again in an hour.");
  const who = await voter(req);
  const pool = await db();
  let result;
  if ("analysisId" in v) {
    result = await pool.query(
      `
INSERT INTO repo_feedback(analysis_id,${who.column},rating,tags,comment)
SELECT id,$2,$3,$4,$5 FROM repo_analyses WHERE id=$1
ON CONFLICT(analysis_id,${who.column}) DO UPDATE SET rating=excluded.rating,tags=excluded.tags,comment=excluded.comment,updated_at=now()`,
      [v.analysisId, who.id, v.rating, [...new Set(v.tags)], v.comment || null],
    );
  } else {
    // repo_answers.event_id is the signed-in answer's primary key.
    // Guest questions have no stored answer text, only an owned, completed event.
    const target = who.guest ? "event_id" : "answer_id";
    const source = who.guest
      ? "SELECT id FROM generation_events WHERE id=$1 AND guest_id=$2 AND kind='repo_chat' AND status='completed'"
      : "SELECT event_id AS id FROM repo_answers WHERE event_id=$1 AND user_id=$2";
    result = await pool.query(
      `
INSERT INTO repo_feedback(${target},${who.column},rating)
SELECT id,$2,$3 FROM (${source}) owned
ON CONFLICT(${target}) DO UPDATE SET rating=excluded.rating,updated_at=now()`,
      [v.eventId, who.id, v.rating],
    );
  }
  if (!result.rowCount) return fail(404, "Map or answer unavailable.");
  captureServer("repo_feedback_given", who.guest ? visitor(req, "guest:" + who.id) : who.id, { rating:v.rating, tags:"tags" in v ? new Set(v.tags).size : 0 });
  return Response.json(
    { ok: true },
    {
      headers: who.guest?.isNew
        ? { "Set-Cookie": guestCookieHeader(who.id) }
        : {},
    },
  );
}
