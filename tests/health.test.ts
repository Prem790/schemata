import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/lib/uml/render", () => ({ plantumlHealthy: async () => false }));
vi.mock("@/lib/db/pool", () => ({ dbEnabled: () => false, dbHealthy: async () => false }));
afterEach(() => (vi.unstubAllEnvs(), vi.restoreAllMocks()));

it("says only whether it works in production, and writes what is wrong to the log", async () => {
  vi.stubEnv("NODE_ENV", "production");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { GET } = await import("@/app/api/health/route");
  const res = await GET();
  expect(res.status).toBe(503);
  expect(Object.keys(await res.json()).sort()).toEqual(["historyEnabled", "maxDiagrams", "ok"]);
  expect(log.mock.calls[0].join(" ")).toContain('"plantuml":false');
});
