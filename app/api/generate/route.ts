import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { dbEnabled } from "@/lib/db/pool";
import * as store from "@/lib/db/store";
import {
  type GenerationEvent,
  runGeneration,
} from "@/lib/generation/orchestrator";
import { createRecorder } from "@/lib/generation/recorder";
import { type ParentContext, appendChange } from "@/lib/generation/update";
import { PROMPT_VERSION } from "@/lib/llm/prompts";
import { getProvider } from "@/lib/llm/provider";
import { GenerateRequest } from "@/lib/schemas";
import { finishGeneration, startGeneration } from "@/lib/db/rateLimit";
import { clientIp, hasApiToken, userIdFromRequest } from "@/lib/session";
import { renderPlantUml } from "@/lib/uml/render";
import {
  DIAGRAM_TYPES,
  type DiagramType,
  normalizeDiagramTypes,
} from "@/lib/uml/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

type SaveTarget = {
  conversationId: string;
  versionId: string;
  versionNo: number;
};
type Prepared = {
  target?: SaveTarget;
  lines?: ParentContext[];
  generationPrompt?: string;
  feedbackHints?: Partial<Record<DiagramType, string[]>>;
  notice?: string;
  response?: Response;
  /** Rate-limit event to close when the generation ends. */
  eventId?: string;
};

/**
 * Decides where this generation is saved. Returns a target, nothing (saving is off or there is no user),
 * or an error response for a bad conversation_id. Database failures don't block generation; they come
 * back as a notice and the diagrams are still produced.
 */
async function prepareSave(
  req: Request,
  body: GenerateRequest,
  types: DiagramType[],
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
  let userId = userIdFromRequest(req);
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
      limit = await startGeneration(userId, clientIp(req), viaApiKey);
    } catch (err) {
      console.error(
        "[generate] could not check limits:",
        (err as Error).message,
      );
      return {
        response: error(
          503,
          "limits_unavailable",
          "Can't check usage limits right now. Try again in a minute.",
        ),
      };
    }
    if (!limit.ok) {
      const res = error(429, limit.code, limit.message);
      res.headers.set("Retry-After", String(limit.retryAfterSec));
      return { response: res };
    }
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
    // Learning in context from feedback: mistakes users flagged on earlier diagrams of these types.
    const feedbackHints: Partial<Record<DiagramType, string[]>> = {};
    for (const type of types) {
      const hints = await store.getFeedbackHints(userId, type).catch(() => []);
      if (hints.length) feedbackHints[type] = hints;
    }
    return {
      target: {
        conversationId,
        versionId: version.id,
        versionNo: version.versionNo,
      },
      lines,
      generationPrompt,
      feedbackHints,
      eventId,
    };
  } catch (err) {
    console.error(
      "[generate] could not prepare saving:",
      (err as Error).message,
    );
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

/** Marks the rate-limit event finished (best effort: a stuck event stops counting as "in progress" after 10 minutes). */
async function finish(eventId?: string) {
  if (eventId)
    await finishGeneration(eventId).catch((e) =>
      console.error("[generate] could not close event:", (e as Error).message),
    );
}

/**
 * POST /api/generate
 * Body: { "prompt": string, "diagram_types": string[], "conversation_id"?: uuid, "user_email"?: string }
 * Streams Server-Sent Events by default; add ?stream=false to get one JSON response at the end.
 * Requires a signed-in session cookie, or "Authorization: Bearer <API_TOKEN>" together with "user_email".
 * Usage limits apply (see lib/db/rateLimit.ts); over a limit the answer is 429 with a Retry-After header.
 */
export async function POST(req: Request) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return error(400, "invalid_json", "Request body must be JSON.");
  }
  const parsed = GenerateRequest.safeParse(raw);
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
    return error(500, "llm_not_configured", (err as Error).message);
  }

  const save = await prepareSave(req, body, normalized.types);
  if (save.response) return save.response;
  const recorder = save.target ? createRecorder(save.target, llm.model) : null;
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
          llm,
          render: renderPlantUml,
          emit: (e) => {
            events.push(e);
            recorder?.record(e);
          },
        },
        lines,
        { feedbackHints: save.feedbackHints },
      );
    } finally {
      await finish(save.eventId);
    }
    await recorder?.flush();
    const done = events.find((e) => e.event === "done");
    return NextResponse.json({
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
      timings: done?.event === "done" ? done.data : null,
    });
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
            llm,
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
        emit({ event: "error", data: { message: (err as Error).message } });
      } finally {
        await finish(save.eventId);
        if (recorder && !(await recorder.flush())) {
          send({
            event: "notice",
            data: { message: "Some of this chat couldn't be saved." },
          });
        }
        if (doneEvent) send(doneEvent);
        if (!closed) controller.close();
      }
    },
  });

  return new Response(body$, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
