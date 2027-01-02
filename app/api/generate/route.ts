import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { captureServer, visitor } from "@/lib/analytics/server";
import { config } from "@/lib/config";
import { dbEnabled } from "@/lib/db/pool";
import * as store from "@/lib/db/store";
import {
  type GenerationEvent,
  runGeneration,
} from "@/lib/generation/orchestrator";
import { createRecorder } from "@/lib/generation/recorder";
import { type RunStatus, recordRun } from "@/lib/db/usageLog";
import { type ParentContext, appendChange } from "@/lib/generation/update";
import { guestCookieHeader, guestIdentity } from "@/lib/guest/cookie";
import {
  GUEST_MAX_DIAGRAMS,
  MAX_STATE_BYTES,
  type GuestState,
  createGuestCollector,
  decodeGuestState,
  encodeGuestState,
  guestDesignLines,
  lastGuestPrompt,
} from "@/lib/guest/state";
import { startOnce } from "@/lib/http/once";
import { reportProblem } from "@/lib/problems";
import { readJson } from "@/lib/http/json";
import { verifyTurnstile } from "@/lib/guest/turnstile";
import { PROMPT_VERSION } from "@/lib/llm/prompts";
import { getProvider } from "@/lib/llm/provider";
import { GenerateRequest } from "@/lib/schemas";
import {
  type LimitResult,
  guestUsage,
  startGeneration,
  startGuestGeneration,
} from "@/lib/db/rateLimit";
import { clientNetwork, currentUserId, hasApiToken } from "@/lib/session";
import { renderPlantUml } from "@/lib/uml/render";
import { type LlmCall, recordCalls, summarize } from "@/lib/usage/cost";
import {
  DIAGRAM_TYPES,
  type DiagramType,
  normalizeDiagramTypes,
} from "@/lib/uml/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** For a failure we didn't foresee. The details are in Sentry. */
const BROKEN = "Something went wrong on our side. Try again in a minute.";

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

function limitError(distinctId: string, limit: Exclude<LimitResult, { ok: true }>) {
  captureServer("limit_hit", distinctId, { kind: "design", limit: limit.code });
  const res = error(429, limit.code, limit.message);
  res.headers.set("Retry-After", String(limit.retryAfterSec));
  return res;
}

type SaveTarget = {
  conversationId: string;
  versionId: string;
  versionNo: number;
};
/** A guest generation: nothing is saved; the chat so far comes from (and goes back to) the browser as a signed token. */
type GuestRun = {
  id: string;
  /** Set when this request created the guest id, so the response must set the cookie. */
  newCookie: boolean;
  state: GuestState;
  collector: ReturnType<typeof createGuestCollector>;
};
type Prepared = {
  target?: SaveTarget;
  guest?: GuestRun;
  lines?: ParentContext[];
  generationPrompt?: string;
  feedbackHints?: Partial<Record<DiagramType, string[]>>;
  notice?: string;
  response?: Response;
  /** Rate-limit event to close when the generation ends. */
  eventId?: string;
};

/** Learning in context from feedback: mistakes users flagged on earlier diagrams of these types. */
async function hintsFor(userId: string | null, types: DiagramType[]) {
  const feedbackHints: Partial<Record<DiagramType, string[]>> = {};
  for (const type of types) {
    const hints = await store.getFeedbackHints(userId, type).catch(() => []);
    if (hints.length) feedbackHints[type] = hints;
  }
  return feedbackHints;
}

/**
 * Decides where this generation is saved. Returns a target, nothing (saving is off), or an error response for a bad
 * conversation_id. Database failures don't block generation; they come back as a notice and the diagrams are still
 * produced. `userId` is the signed-in user, if any; without one, the owner's API token with user_email is required.
 */
async function prepareSave(
  req: Request,
  body: GenerateRequest,
  types: DiagramType[],
  signedInUserId: string | null,
): Promise<Prepared> {
  const viaApiKey = hasApiToken(req);
  if (!dbEnabled()) {
    // No database means no accounts and no limits: fine for local development, never for a public server.
    if (process.env.NODE_ENV === "production" && !viaApiKey) {
      return {
        response: error(
          503,
          "not_configured",
          "This server isn't set up for public use (no database).",
        ),
      };
    }
    return body.conversation_id
      ? {
          response: error(
            400,
            "history_disabled",
            "Saving is off on this server (no DATABASE_URL).",
          ),
        }
      : {};
  }

  // Who is asking: a signed-in browser (cookie), or the owner's scripts (API token + user_email).
  let userId = signedInUserId;
  if (!userId && !(viaApiKey && body.user_email)) {
    return {
      response: error(
        401,
        "not_signed_in",
        "Sign in first to generate diagrams.",
      ),
    };
  }

  let eventId: string | undefined;
  try {
    if (!userId) userId = (await store.upsertUser(body.user_email!)).id;

    let conversationId = body.conversation_id;
    if (
      conversationId &&
      !(await store.ownsConversation(userId, conversationId))
    ) {
      return {
        response: error(
          404,
          "conversation_not_found",
          "No such conversation for this user.",
        ),
      };
    }

    // Usage limits: per user, per network, app-wide, and one generation at a time.
    let limit;
    try {
      limit = await startGeneration(userId, clientNetwork(req), viaApiKey);
    } catch (err) {
      reportProblem("database", "could not check limits", err);
      return {
        response: error(
          503,
          "limits_unavailable",
          "Can't check usage limits right now. Try again in a minute.",
        ),
      };
    }
    if (!limit.ok) return { response: limitError(userId ?? "api", limit) };
    eventId = limit.eventId;

    // A follow-up in an existing chat updates one of its designs (case 2) instead of starting over.
    // The orchestrator picks which design line the message is about; the final history is saved with the spec.
    let lines: ParentContext[] = [];
    let generationPrompt = body.prompt;
    if (conversationId) {
      lines = await store.getDesignLines(conversationId);
      if (!lines.length) {
        // No usable earlier design (e.g. v1 failed early): design from scratch using the whole history.
        const previous = await store.lastEffectivePrompt(conversationId);
        if (previous) generationPrompt = appendChange(previous, body.prompt);
      }
    }
    conversationId ??= await store.createConversation(
      userId,
      body.prompt.split("\n")[0].slice(0, 80),
    );
    const version = await store.createVersion(
      conversationId,
      body.prompt,
      types,
      PROMPT_VERSION,
      generationPrompt,
    );
    return {
      target: {
        conversationId,
        versionId: version.id,
        versionNo: version.versionNo,
      },
      lines,
      generationPrompt,
      feedbackHints: await hintsFor(userId, types),
      eventId,
    };
  } catch (err) {
    reportProblem("database", "could not prepare saving", err);
    // Without a user or a limit check we don't generate; past that point, the diagrams are still produced.
    if (!userId || !eventId)
      return {
        response: error(
          503,
          "database_unavailable",
          "The database is unavailable. Try again in a minute.",
        ),
      };
    return {
      notice:
        "This chat couldn't be saved (database unavailable). The diagrams are still generated.",
      eventId,
    };
  }
}

/**
 * Guest mode: a visitor without an account. Checks, in order: no saved chat, at most 4 diagram types, a valid chat
 * token for follow-ups, the bot check (Cloudflare Turnstile), then the guest limits. Nothing is saved; the chat so far
 * comes back to the browser as a signed token at the end.
 */
async function prepareGuest(
  req: Request,
  body: GenerateRequest,
  types: DiagramType[],
  guest: { id: string; isNew: boolean },
): Promise<Prepared> {
  if (body.conversation_id) {
    return { response: error(401, "not_signed_in", "Sign in to continue a saved chat.") };
  }
  if (types.length > GUEST_MAX_DIAGRAMS) {
    return {
      response: error(
        400,
        "too_many_diagrams",
        `Without an account you can pick up to ${GUEST_MAX_DIAGRAMS} diagram types. Sign in for up to ${config.maxDiagrams}.`,
      ),
    };
  }

  let state: GuestState = { v: 1, guestId: guest.id, issuedAt: Date.now(), versions: [] };
  if (body.guest_state) {
    const decoded = guest.isNew ? null : decodeGuestState(body.guest_state, guest.id);
    if (!decoded) {
      return {
        response: error(400, "invalid_guest_state", "This chat has expired. Start a new chat to continue."),
      };
    }
    state = decoded;
  }

  const ip = clientNetwork(req);
  const bot = await verifyTurnstile(body.turnstile_token, req);
  if (!bot.ok) {
    return { response: error(bot.code === "bot_check_failed" ? 403 : 503, bot.code, bot.message) };
  }

  let limit;
  try {
    limit = await startGuestGeneration(guest.id, ip);
  } catch (err) {
    reportProblem("database", "could not check guest limits", err);
    return { response: error(503, "limits_unavailable", "Can't check usage limits right now. Try again in a minute.") };
  }
  if (!limit.ok) return { response: limitError(visitor(req, "guest:" + guest.id), limit) };

  // A follow-up builds on the designs in the guest's chat, exactly like a saved chat.
  const lines = guestDesignLines(state);
  let generationPrompt = body.prompt;
  if (!lines.length) {
    const previous = lastGuestPrompt(state);
    if (previous) generationPrompt = appendChange(previous, body.prompt);
  }
  return {
    guest: {
      id: guest.id,
      newCookie: guest.isNew,
      state,
      collector: createGuestCollector({
        id: crypto.randomUUID(),
        versionNo: state.versions.length + 1,
        prompt: body.prompt,
        types,
        effectivePrompt: generationPrompt,
      }),
    },
    lines,
    generationPrompt,
    feedbackHints: await hintsFor(null, types),
    eventId: limit.eventId,
  };
}

/**
 * Closes the rate-limit event with how the run ended, its time and its model calls and cost (best effort: a stuck
 * event stops counting as "in progress" after 10 minutes).
 */
async function finish(eventId: string | undefined, status: RunStatus, startedAt: number, calls: LlmCall[], who: Who) {
  const totalMs = Date.now() - startedAt;
  if (eventId) await recordRun(eventId, { status, totalMs, calls });
  const usage = summarize(calls);
  captureServer("design_generated", who.distinctId, {
    status,
    kind: who.kind,
    diagram_types: who.diagramTypes,
    follow_up: who.followUp,
    seconds: Math.round(totalMs / 100) / 10,
    llm_calls: usage.llmCalls,
    cost_usd: usage.costUsd,
  });
}

/** Who a generation was for, for product analytics (an account id or a random guest id, never an email). */
type Who = { distinctId: string; kind: "user" | "guest" | "api"; diagramTypes: number; followUp: boolean };

/** The guest's chat including this message, as a signed token, and how many free designs are left today. */
async function guestResult(req: Request, guest: GuestRun) {
  const state: GuestState = {
    ...guest.state,
    issuedAt: Date.now(),
    versions: [...guest.state.versions, guest.collector.version()],
  };
  const remaining = await guestUsage(guest.id, clientNetwork(req))
    .then((u) => u.remaining)
    .catch(() => null);
  return { token: encodeGuestState(state), remaining };
}

/**
 * POST /api/generate
 * Body: { "prompt": string, "diagram_types": string[], "conversation_id"?: uuid, "user_email"?: string,
 *         "guest_state"?: string, "turnstile_token"?: string }
 * Streams Server-Sent Events by default; add ?stream=false to get one JSON response at the end.
 * Signed in (session cookie), the owner's API token with "user_email", or a guest: guests need a Turnstile token, get
 * a few designs a day, and receive a "guest_state" event with their chat as a signed token to send back next time.
 * Usage limits apply (see lib/db/rateLimit.ts); over a limit the answer is 429 with a Retry-After header.
 */
export async function POST(req: Request) {
  const json = await readJson(req, MAX_STATE_BYTES);
  if (json.tooLarge) return error(413, "body_too_large", "This request is too large.");
  if (json.value === null) return error(400, "invalid_json", "Request body must be JSON.");
  const parsed = GenerateRequest.safeParse(json.value);
  if (!parsed.success)
    return error(
      400,
      "invalid_request",
      parsed.error.issues.map((i) => i.message).join(" "),
    );

  const body = parsed.data;
  if (body.prompt.length > config.maxPromptChars) {
    return error(
      400,
      "prompt_too_long",
      `Prompt must be at most ${config.maxPromptChars} characters.`,
    );
  }
  const normalized = normalizeDiagramTypes(body.diagram_types);
  if (!normalized.ok) {
    return error(
      400,
      "unsupported_diagram_type",
      `Unsupported diagram type(s): ${normalized.unknown.join(", ")}. Supported: ${DIAGRAM_TYPES.join(", ")}.`,
    );
  }
  if (normalized.types.length > config.maxDiagrams) {
    return error(
      400,
      "too_many_diagrams",
      `At most ${config.maxDiagrams} diagram types per request.`,
    );
  }

  let llm;
  try {
    llm = await getProvider();
  } catch (err) {
    reportProblem("ai", "not set up", err);
    return error(503, "llm_not_configured", "New designs can't be made right now. Try again later.");
  }

  // Signed in, the owner's API token, or a guest (only where there is a database to count guest designs).
  const userId = dbEnabled() ? await currentUserId(req) : null;
  const isGuest = dbEnabled() && !userId && !(hasApiToken(req) && body.user_email);
  const guestId = isGuest ? guestIdentity(req) : null;
  // A new guest gets their cookie on every response, errors included, so the next request is counted against it.
  const withGuestCookie = <R extends Response>(res: R): R => {
    if (guestId?.isNew) res.headers.append("Set-Cookie", guestCookieHeader(guestId.id));
    return res;
  };

  // Every model call of this request is recorded and priced, for cost tracking (lib/db/usageLog.ts).
  const usage = recordCalls(llm, config.llmPrices);
  const startedAt = Date.now();
  const who: Who = {
    distinctId: guestId ? visitor(req, "guest:" + guestId.id) : (userId ?? "api"),
    kind: guestId ? "guest" : userId ? "user" : "api",
    diagramTypes: normalized.types.length,
    followUp: !!(body.conversation_id || body.guest_state),
  };

  // A double click, or a request the browser sent twice: one design, paid for once.
  const { turnstile_token: _, ...same } = body;
  const done = startOnce(userId ?? guestId?.id ?? body.user_email ?? "api", same);
  if (!done) return withGuestCookie(error(409, "duplicate", "You just sent this. The design is already being made."));

  const save = guestId
    ? await prepareGuest(req, body, normalized.types, guestId)
    : await prepareSave(req, body, normalized.types, userId);
  if (save.response) {
    done();
    return withGuestCookie(save.response);
  }
  const recorder = save.target ? createRecorder(save.target, llm.model) : null;
  const guest = save.guest;
  const prompt = save.generationPrompt ?? body.prompt;
  const lines = save.lines ?? [];

  const stream = new URL(req.url).searchParams.get("stream") !== "false";

  if (!stream) {
    const events: GenerationEvent[] = [];
    let result;
    try {
      result = await runGeneration(
        prompt,
        normalized.types,
        {
          llm: usage.llm,
          render: renderPlantUml,
          emit: (e) => {
            events.push(e);
            recorder?.record(e);
            guest?.collector.record(e);
          },
        },
        lines,
        { feedbackHints: save.feedbackHints },
      );
    } catch (err) {
      Sentry.captureException(err);
      recorder?.record({ event: "error", data: { message: BROKEN } });
      return withGuestCookie(error(500, "generation_failed", BROKEN));
    } finally {
      done();
      await finish(save.eventId, result?.status ?? "failed", startedAt, usage.calls, who);
    }
    await recorder?.flush();
    const guestOut = guest ? await guestResult(req, guest) : null;
    const ended = events.find((e) => e.event === "done");
    return withGuestCookie(
      NextResponse.json({
        status: result.status,
        conversation_id: save.target?.conversationId ?? null,
        version_id: save.target?.versionId ?? null,
        version_no: save.target?.versionNo ?? null,
        notice: save.notice ?? null,
        updated_from_version: (() => {
          const spec = events.find((e) => e.event === "spec");
          return spec?.event === "spec" && spec.data.relation === "update"
            ? spec.data.parentVersionNo
            : null;
        })(),
        changes: result.changes,
        design_issues: (() => {
          const spec = events.find((e) => e.event === "spec");
          return spec?.event === "spec" ? spec.data.issues : [];
        })(),
        design_status: (() => {
          const spec = events.find((e) => e.event === "spec");
          return spec?.event === "spec" ? spec.data.designStatus : null;
        })(),
        review: (() => {
          const spec = events.find((e) => e.event === "spec");
          return spec?.event === "spec" ? (spec.data.review ?? null) : null;
        })(),
        answer: result.answer ?? null,
        spec: result.spec,
        diagrams: result.diagrams.map(({ attempts, ...d }) => d),
        timings: ended?.event === "done" ? ended.data : null,
        guest_state: guestOut?.token ?? null,
        guest_remaining: guestOut?.remaining ?? null,
      }),
    );
  }

  const encoder = new TextEncoder();
  const body$ = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (e: GenerationEvent) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(
              `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`,
            ),
          );
        } catch {
          closed = true; // client went away; generation (and saving) keeps running to completion
        }
      };
      const emit = (e: GenerationEvent) => {
        recorder?.record(e);
        guest?.collector.record(e);
        // Hold "done" until everything is saved, so a reload right after shows the full chat.
        if (e.event !== "done") send(e);
      };

      if (save.target) send({ event: "conversation", data: save.target });
      if (save.notice)
        send({ event: "notice", data: { message: save.notice } });

      let doneEvent: GenerationEvent | null = null;
      try {
        await runGeneration(
          prompt,
          normalized.types,
          {
            llm: usage.llm,
            render: renderPlantUml,
            emit: (e) => {
              if (e.event === "done") doneEvent = e;
              emit(e);
            },
          },
          lines,
          { feedbackHints: save.feedbackHints },
        );
      } catch (err) {
        Sentry.captureException(err);
        emit({ event: "error", data: { message: BROKEN } });
      } finally {
        done();
        const ended = doneEvent as GenerationEvent | null;
        await finish(save.eventId, ended?.event === "done" ? ended.data.status : "failed", startedAt, usage.calls, who);
        if (recorder && !(await recorder.flush())) {
          send({
            event: "notice",
            data: { message: "Some of this chat couldn't be saved." },
          });
        }
        if (guest) send({ event: "guest_state", data: await guestResult(req, guest) });
        if (doneEvent) send(doneEvent);
        if (!closed) controller.close();
      }
    },
  });

  return withGuestCookie(
    new Response(body$, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    }),
  );
}
