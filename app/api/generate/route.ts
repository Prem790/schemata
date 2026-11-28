import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { type GenerationEvent, runGeneration } from "@/lib/generation/orchestrator";
import { getProvider } from "@/lib/llm/provider";
import { GenerateRequest } from "@/lib/schemas";
import { renderPlantUml } from "@/lib/uml/render";
import { DIAGRAM_TYPES, normalizeDiagramTypes } from "@/lib/uml/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function badRequest(code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status: 400 });
}

/**
 * POST /api/generate
 * Body: { "prompt": string, "diagram_types": string[] }  (the assignment's format)
 * Streams Server-Sent Events by default; add ?stream=false to get one JSON response at the end.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return badRequest("invalid_json", "Request body must be JSON.");
  }
  const parsed = GenerateRequest.safeParse(body);
  if (!parsed.success) return badRequest("invalid_request", parsed.error.issues.map((i) => i.message).join(" "));

  const { prompt, diagram_types } = parsed.data;
  if (prompt.length > config.maxPromptChars) {
    return badRequest("prompt_too_long", `Prompt must be at most ${config.maxPromptChars} characters.`);
  }
  const normalized = normalizeDiagramTypes(diagram_types);
  if (!normalized.ok) {
    return badRequest(
      "unsupported_diagram_type",
      `Unsupported diagram type(s): ${normalized.unknown.join(", ")}. Supported: ${DIAGRAM_TYPES.join(", ")}.`,
    );
  }
  if (normalized.types.length > config.maxDiagrams) {
    return badRequest("too_many_diagrams", `At most ${config.maxDiagrams} diagram types per request.`);
  }

  let llm;
  try {
    llm = await getProvider();
  } catch (err) {
    return NextResponse.json({ error: { code: "llm_not_configured", message: (err as Error).message } }, { status: 500 });
  }

  const stream = new URL(req.url).searchParams.get("stream") !== "false";

  if (!stream) {
    const events: GenerationEvent[] = [];
    const result = await runGeneration(prompt, normalized.types, {
      llm,
      render: renderPlantUml,
      emit: (e) => events.push(e),
    });
    const done = events.find((e) => e.event === "done");
    return NextResponse.json({
      status: result.status,
      spec: result.spec,
      diagrams: result.diagrams.map(({ attempts, ...d }) => d),
      timings: done?.event === "done" ? done.data : null,
    });
  }

  const encoder = new TextEncoder();
  const body$ = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const emit = (e: GenerationEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`));
        } catch {
          closed = true; // client went away; generation keeps running to completion
        }
      };
      try {
        await runGeneration(prompt, normalized.types, { llm, render: renderPlantUml, emit });
      } catch (err) {
        emit({ event: "error", data: { message: (err as Error).message } });
      } finally {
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
