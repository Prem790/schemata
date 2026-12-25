import { createHash } from "node:crypto";
import { it, expect } from "vitest";
import { unzipSync } from "fflate";
import { buildKit, orderComponents } from "@/lib/export/buildkit";
import { versionFile } from "@/lib/export/files";
import { componentFromSpec } from "@/lib/uml/fromSpec";
import { CAB_SPEC } from "./fixtures/cabSpec";
import type { ExportVersion } from "@/lib/db/exports";
const version: ExportVersion = {
  id: "fixture",
  ownerId: "owner",
  versionNo: 1,
  originalPrompt: "Build a booking system.",
  createdAt: "2026-12-01T00:00:00Z",
  spec: CAB_SPEC,
  diagrams: [
    {
      id: "d",
      type: "component",
      status: "ok",
      plantuml: componentFromSpec(CAB_SPEC),
      svg: null,
      explanation: null,
    },
  ],
};
it("produces stable complete prompts and diagram sources", () => {
  const files = buildKit(version);
  expect(files).toEqual(buildKit(version));
  const agents = files.find((f) => f.path === "AGENTS.md")!.content;
  const prompts = files.filter((f) => f.path.startsWith("milestones/"));
  expect(prompts).toHaveLength(6);
  for (const c of CAB_SPEC.components) {
    expect(agents).toContain(c.name);
    expect(prompts.slice(1, 3).some((f) => f.content.includes(c.name))).toBe(
      true,
    );
  }
  for (const f of prompts)
    for (const heading of [
      "Goal",
      "Components touched",
      "Acceptance criteria",
      "Likely files",
      "Done when",
    ])
      expect(f.content).toContain("## " + heading);
  expect(files.map((f) => f.path)).toContain("docs/diagrams/component.mmd");
  expect(files.find((f) => f.path.endsWith(".puml"))?.content).toBe(
    version.diagrams[0].plantuml,
  );
  expect(
    createHash("sha256").update(JSON.stringify(files)).digest("hex"),
  ).toMatchInlineSnapshot(
    `"33be8c1c18e7ec38b9efa0c2ddf37a2d6e055c607081b0559e4bb6f44b109b4e"`,
  );
});
it("orders providers, resolves interface names and breaks a cycle before its dependents", () => {
  const part = (name: string, ...requires: string[]) => ({
    ...CAB_SPEC.components[0],
    name,
    requires,
    provides: [name + "API"],
  });
  const { ordered, cycles } = orderComponents([
    part("UI", "BAPI"),
    part("A", "B"),
    part("B", "A", "Store"),
    part("Store"),
  ]);
  expect(ordered.map((c) => c.name)).toEqual(["Store", "B", "A", "UI"]);
  expect(cycles).toEqual(["B"]);
  expect(
    orderComponents([
      part("consumer", "midAPI"),
      part("mid", "data"),
      part("data"),
    ]).ordered.map((c) => c.name),
  ).toEqual(["data", "mid", "consumer"]);
});
it("folds release work into the fifth prompt for a small design", () => {
  const files = buildKit({
    ...version,
    originalPrompt: "Use Python and SQLite.",
    spec: {
      ...CAB_SPEC,
      components: [],
      interactions: [],
      stateMachines: [],
      deployment: [],
    },
  });
  expect(files.filter((f) => f.path.startsWith("milestones/"))).toHaveLength(5);
  expect(files[0].content).toContain("Python");
  expect(
    files.find((f) => f.path.startsWith("milestones/05"))?.content,
  ).toContain("README.md");
});
it("builds a deterministic ZIP without a model or renderer", async () => {
  const kit = await versionFile(version, "buildkit");
  expect(kit.filename).toBe("cab-booking-platform-build-kit.zip");
  expect(kit.milestones).toBe(6);
  expect(
    Object.keys(unzipSync(kit.body as Uint8Array)).filter(
      (path) => !path.endsWith("/"),
    ),
  ).toEqual(
    buildKit(version).map((f) => "cab-booking-platform-build-kit/" + f.path),
  );
  expect((await versionFile(version, "buildkit")).body).toEqual(kit.body);
});

it("orders by interaction calls, names folders by kind and lists each goal once", () => {
  const files = buildKit(version);
  const structure = files.find((f) => f.path === "structure.txt")!.content;
  expect(structure).toContain("apps/customer-app/");
  expect(structure).toContain("services/ride-service/");
  expect(structure).not.toMatch(/\/\d{2}-/);
  // Services that the apps call come before the apps, even though the design leaves "requires" empty.
  const { ordered } = orderComponents(
    CAB_SPEC.components,
    CAB_SPEC.interactions.flatMap((i) => i.steps),
  );
  const at = (n: string) => ordered.findIndex((c) => c.name === n);
  expect(at("RideService")).toBeLessThan(at("CustomerApp"));
  expect(at("RideService")).toBeLessThan(at("DriverApp"));
  // Outside the release checklist, each goal appears in exactly one milestone.
  const prompts = files.filter((f) => f.path.startsWith("milestones/") && !f.path.includes("release"));
  for (const g of CAB_SPEC.goals)
    expect(prompts.filter((f) => f.content.includes(g.id + " — ")).length).toBe(1);
  // Readable scenarios instead of one long line.
  const flows = files.find((f) => f.path.includes("end-to-end"))!.content;
  expect(flows).toContain("## Scenarios");
  expect(flows).toMatch(/\n1\. /);
  expect(files.find((f) => f.path === "AGENTS.md")!.content).not.toContain("none specified");
});
