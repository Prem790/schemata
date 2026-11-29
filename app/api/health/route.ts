import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { dbEnabled, dbHealthy } from "@/lib/db/pool";
import { plantumlHealthy } from "@/lib/uml/render";

export const dynamic = "force-dynamic";

/** GET /api/health: PlantUML up? LLM key set? Database reachable (when configured)? */
export async function GET() {
  const [plantuml, db] = await Promise.all([plantumlHealthy(), dbHealthy()]);
  const llmConfigured =
    config.llmProvider === "mock" || Boolean(config.llmProvider === "openai" ? config.openaiApiKey : config.geminiApiKey);
  const historyEnabled = dbEnabled();
  let sessionSecret = true;
  try {
    void config.sessionSecret;
  } catch {
    sessionSecret = false;
  }
  // The database is optional: only an enabled-but-unreachable database makes the service unhealthy.
  const ok = plantuml && llmConfigured && (!historyEnabled || (db && sessionSecret));
  return NextResponse.json(
    {
      ok,
      plantuml,
      llmProvider: config.llmProvider,
      llmConfigured,
      model: config.llmModel,
      maxDiagrams: config.maxDiagrams,
      historyEnabled,
      db,
      sessionSecret,
    },
    { status: ok ? 200 : 503 },
  );
}
