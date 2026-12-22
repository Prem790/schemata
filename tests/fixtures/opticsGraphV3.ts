import type { RepoGraph } from "@/lib/repo/graph";

/**
 * The diagram engine v3 drew for Prem790/optics-framework with gpt-5.4-mini (23 Dec 2026), as a layout fixture. Its
 * "LLM models -> LLM providers" pair isn't connected to the rest, which once made the layout place it apart and the
 * group areas overlap.
 */
const P = "optics_framework/";
const part = (id: string, label: string, group: string, main: string | null, kind = "code") => ({ id, label, group, kind, description: label, paths: main ? [main] : [], main, fileCount: main ? 3 : 0 });
const e = (from: string, to: string, label: string, source: "code" | "inferred" = "code", weight = 3) => ({ from, to, label, source, weight });

export const opticsGraphV3: RepoGraph = {
  summary: "Optics Framework is a data-driven test automation engine.",
  howItWorks: [],
  groups: [
    { id: "actors", label: "Users", kind: "other", layer: "actor" },
    { id: "engines", label: "Automation engines", kind: "library", layer: "engine" },
    { id: "ext", label: "External services", kind: "external", layer: "external" },
    { id: "entry", label: "Entry points", kind: "api", layer: "entry" },
    { id: "core", label: "Runtime core", kind: "backend", layer: "core" },
    { id: "data", label: "Data models & config", kind: "data", layer: "data" },
  ],
  parts: [
    part("tester", "Tester", "actors", null, "actor"),
    part("api-client", "API client", "actors", null, "actor"),
    part("mcp-client", "MCP client", "actors", null, "actor"),
    part("python-caller", "Python caller", "actors", null, "actor"),
    part("llm", "LLM models", "engines", `${P}engines/llm_models/openai.py`),
    part("llm-providers", "LLM providers", "ext", null, "external"),
    part("cli", "CLI", "entry", `${P}helper/cli.py`),
    part("serve", "Serve runtime", "entry", `${P}helper/serve.py`),
    part("tools", "Project tools", "entry", `${P}helper/execute.py`),
    part("http", "HTTP API", "entry", `${P}expose_api.py`),
    part("mcp", "MCP server", "entry", `${P}mcp_server.py`),
    part("runner", "Runner", "core", `${P}common/runner/data_reader.py`),
    part("session", "Session core", "core", `${P}common/session_manager.py`),
    part("keywords", "Keyword API", "core", `${P}api/keywords.py`),
    part("shared", "Shared core", "core", `${P}common/utils.py`),
    part("elements", "Element sources", "engines", `${P}engines/elementsources/appium_find_element.py`),
    part("drivers", "Drivers", "engines", `${P}engines/drivers/appium.py`),
    part("vision", "Vision models", "engines", `${P}engines/vision_models/base_methods.py`),
    part("config", "Config", "data", `${P}common/config_handler.py`),
    part("models", "Models", "data", `${P}common/models.py`),
    part("playwright", "Playwright browsers", "ext", null, "external"),
    part("appium", "Appium server", "ext", null, "external"),
    part("ocr", "OCR services", "ext", null, "external"),
  ],
  edges: [
    e("tester", "cli", "uses"),
    e("api-client", "http", "calls"),
    e("mcp-client", "mcp", "uses"),
    e("python-caller", "keywords", "uses", "inferred", 0),
    e("llm", "llm-providers", "calls", "inferred", 0),
    e("cli", "tools", "dispatches"),
    e("serve", "tools", "checks"),
    e("serve", "http", "hosts"),
    e("tools", "runner", "runs"),
    e("tools", "shared", "uses"),
    e("tools", "config", "uses"),
    e("http", "runner", "streams"),
    e("http", "session", "manages"),
    e("http", "keywords", "routes"),
    e("mcp", "keywords", "invokes"),
    e("mcp", "runner", "controls"),
    e("runner", "session", "opens"),
    e("runner", "keywords", "executes"),
    e("runner", "models", "uses"),
    e("session", "keywords", "binds"),
    e("keywords", "shared", "uses"),
    e("keywords", "elements", "locates", "inferred", 0),
    e("elements", "shared", "uses"),
    e("elements", "drivers", "captures"),
    e("elements", "vision", "falls back", "inferred", 0),
    e("drivers", "playwright", "launches", "inferred", 0),
    e("drivers", "appium", "connects", "inferred", 0),
    e("vision", "ocr", "uses", "inferred", 0),
  ],
};
