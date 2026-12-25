import { CAB_SPEC } from "./fixtures/cabSpec";
import { vi, it, expect } from "vitest";
import { captureServer } from "@/lib/analytics/server";
import { GET } from "@/app/api/versions/[id]/export/route";
vi.mock("@/lib/analytics/server", () => ({ captureServer: vi.fn() }));
vi.mock("@/lib/db/pool", () => ({ dbEnabled: () => true }));
vi.mock("@/lib/db/exports", () => ({
  getExportVersion: async () => ({
    ownerId: "user-1",
    spec: CAB_SPEC,
    diagrams: [],
    originalPrompt: "Booking platform",
    createdAt: "2026-12-01",
    versionNo: 1,
  }),
}));
vi.mock("@/lib/export/http", () => ({
  canRead: async () => "owner",
  send: () => new Response("download"),
}));
vi.mock("@/lib/export/limits", () => ({
  takeRender: () => ({ ok: true }),
  withBuildSlot: (fn: () => unknown) => fn(),
}));
it("counts only a successful Build Kit response, never a standard ZIP", async () => {
  for (const format of ["zip", "buildkit"])
    await GET(new Request("http://localhost/?format=" + format), {
      params: Promise.resolve({ id: crypto.randomUUID() }),
    });
  expect(captureServer).toHaveBeenCalledExactlyOnceWith(
    "buildkit_exported",
    "user-1",
    { milestones: 6 },
  );
});
