import { expect, it } from "vitest";
import { moduleWords, proseTokens } from "@/lib/repo/display";

it("humanizes merged modules without rewriting paths, dotted names or ordinary adjectives", () => {
  const text =
    "runtime-utils and request-helpers use http_api, low-level self-heal, src/http_api.py, request-helpers.ts, `runtime-utils` and --http_api.";
  expect(proseTokens(text).map(moduleWords).join("")).toBe(
    "runtime utilities and request helpers use HTTP API, low-level self-heal, src/http_api.py, request-helpers.ts, `runtime-utils` and --http_api.",
  );
});
