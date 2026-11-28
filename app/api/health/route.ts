import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { plantumlHealthy } from "@/lib/uml/render";

export const dynamic = "force-dynamic";

export async function GET() {
  const plantuml = await plantumlHealthy();
  const llmConfigured = config.llmProvider === "mock" || Boolean(config.geminiApiKey);
  return NextResponse.json(
    { ok: plantuml && llmConfigured, plantuml, llmProvider: config.llmProvider, llmConfigured, model: config.llmProvider === "mock" ? "mock-model" : config.geminiModel, maxDiagrams: config.maxDiagrams },
    { status: plantuml && llmConfigured ? 200 : 503 },
  );
}
