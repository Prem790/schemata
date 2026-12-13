import plantumlEncoder from "plantuml-encoder";
import { config } from "@/lib/config";

export type RenderResult =
  | { ok: true; svg: string; ms: number }
  | { ok: false; error: string; line?: number; ms: number; unavailable?: boolean };

/**
 * Render PlantUML to SVG with the PlantUML server, which doubles as our syntax validator.
 * On a syntax error the server answers with an error image and the headers
 * X-PlantUML-Diagram-Error / X-PlantUML-Diagram-Error-Line, which we feed back to the LLM.
 */
export async function renderPlantUml(code: string): Promise<RenderResult> {
  const started = Date.now();
  const encoded = plantumlEncoder.encode(code);
  const url = `${config.plantumlUrl}/svg/${encoded}`;

  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(config.renderTimeoutMs) });
  } catch (err) {
    return {
      ok: false,
      unavailable: true,
      error: `PlantUML server unreachable at ${config.plantumlUrl} (${(err as Error).message})`,
      ms: Date.now() - started,
    };
  }

  const ms = Date.now() - started;
  const headerError = res.headers.get("x-plantuml-diagram-error");
  const headerLine = res.headers.get("x-plantuml-diagram-error-line");
  const body = await res.text();

  if (headerError || !res.ok) {
    const line = headerLine ? Number.parseInt(headerLine, 10) : undefined;
    return {
      ok: false,
      error: headerError || `Renderer returned HTTP ${res.status}`,
      line: Number.isFinite(line) ? line : undefined,
      ms,
    };
  }
  // Older server versions return 200 with an error image; detect the marker text as a fallback.
  if (/Syntax Error\?/.test(body)) return { ok: false, error: "Syntax error reported by PlantUML", ms };
  if (!body.includes("<svg")) return { ok: false, error: "Renderer did not return SVG", ms };
  return { ok: true, svg: body, ms };
}

/**
 * Render PlantUML to PNG for exports (images, PDF, previews). Rendered at 150 dpi instead of the default 96 so text
 * stays sharp when the image is zoomed or printed. Null if the renderer is down or the code doesn't render.
 */
export async function renderPng(code: string): Promise<Uint8Array | null> {
  const sharp = code.replace(/^@startuml[^\n]*\n/, (start) => `${start}skinparam dpi 150\n`);
  try {
    const res = await fetch(`${config.plantumlUrl}/png/${plantumlEncoder.encode(sharp)}`, {
      signal: AbortSignal.timeout(config.renderTimeoutMs * 2),
    });
    if (!res.ok || res.headers.get("x-plantuml-diagram-error")) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

export async function plantumlHealthy(): Promise<boolean> {
  const result = await renderPlantUml("@startuml\nA -> B : ping\n@enduml");
  return result.ok;
}
