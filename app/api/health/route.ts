import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { dbEnabled, dbHealthy } from "@/lib/db/pool";
import { reportProblem } from "@/lib/problems";
import { emailConfigured } from "@/lib/email/send";
import { plantumlHealthy } from "@/lib/uml/render";

export const dynamic = "force-dynamic";

/** The last look, kept for 10 seconds: each one draws a diagram, and this address is open to everyone. */
let recent: { at: number; result: Promise<[boolean, boolean]> } | null = null;
function look() {
  recent = { at: Date.now(), result: Promise.all([plantumlHealthy(), dbHealthy()]) };
  return recent.result;
}

/**
 * GET /api/health: does everything work (PlantUML, the model's key, the database and the session secret)? In production
 * the answer doesn't say how the server is set up; what is wrong is written to the server log.
 */
export async function GET() {
  const [plantuml, db] = await (recent && Date.now() - recent.at < 10_000 ? recent.result : look());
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
  const status = ok ? 200 : 503;
  const open = { ok, maxDiagrams: config.maxDiagrams, historyEnabled };
  if (process.env.NODE_ENV === "production") {
    if (!ok) reportProblem("health", "not ok", JSON.stringify({ plantuml, llmConfigured, db, sessionSecret }));
    return NextResponse.json(open, { status });
  }
  return NextResponse.json(
    {
      ...open,
      plantuml,
      llmProvider: config.llmProvider,
      llmConfigured,
      model: config.llmModel,
      db,
      sessionSecret,
      /** Sign-up and password-reset codes need email (Amazon SES); without it they only reach the server log. */
      email: emailConfigured(),
    },
    { status },
  );
}
