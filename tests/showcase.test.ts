import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildKit } from "@/lib/export/buildkit";
import { githubUrl, parseRepoName } from "@/lib/repo/names";
import { ANSWER } from "@/lib/showcase/answer";
import { PRODUCTS, ROWS } from "@/lib/showcase/compare";
import { DESIGN, KIT } from "@/lib/showcase/design";
import { SHOWCASE_MAPS, SHOWCASE_REPO } from "@/lib/showcase/list";
import { CITED, LAYERS, LEGS, MAP, STEPS, arrowExample } from "@/lib/showcase/map";
import { componentFromSpec, sequenceFromSpec } from "@/lib/uml/fromSpec";
import { CAB_SPEC } from "./fixtures/cabSpec";

// The homepage shows saved, real output. These catch a refresh (npm run showcase) that would leave a hole in it.
describe("homepage examples", () => {
  it("has an arrow for every step of the flow, and every step's part on the map", () => {
    expect(STEPS.length).toBeGreaterThan(3);
    expect(LEGS).toHaveLength(STEPS.length - 1);
    for (const l of LEGS) expect(l.d).toMatch(/^M/);
    for (const s of STEPS) {
      expect(s.box.x + s.box.width).toBeLessThanOrEqual(MAP.width);
      expect(s.box.y + s.box.height).toBeLessThanOrEqual(MAP.height);
      expect(s.action.length).toBeGreaterThan(10);
      expect(LAYERS.boxes).toContain(s.label.split(" ")[0]);
    }
  });

  it("links to a fixed commit of a public repository", () => {
    const [owner, name] = SHOWCASE_REPO.split("/");
    expect(parseRepoName(owner, name)).toBeTruthy();
    expect(MAP.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(githubUrl(owner, name, MAP.sha, ANSWER.paths[0])).toContain(MAP.sha);
  });

  it("lights the part that the answer cites", () => {
    expect(CITED.map((c) => c.label)).toEqual(["Session orchestration"]);
  });

  it("shows one arrow read from the code, with its proof, and one that was inferred", () => {
    const solid = arrowExample("code");
    expect(solid.file).toBeTruthy();
    expect(arrowExample("inferred").file).toBeNull();
  });

  it("lists the Build Kit's real files and quotes one word for word", () => {
    const diagrams = (["component", "sequence"] as const).map((type) => ({
      id: type,
      type,
      status: "ok",
      plantuml: type === "component" ? componentFromSpec(CAB_SPEC) : sequenceFromSpec(CAB_SPEC),
      svg: null,
      explanation: null,
    }));
    const files = buildKit({ id: "x", ownerId: "o", versionNo: 1, originalPrompt: DESIGN.prompt, createdAt: "2026-12-30T00:00:00Z", spec: CAB_SPEC, diagrams } as Parameters<typeof buildKit>[0]);
    expect(files.map((f) => f.path).sort()).toEqual([...KIT.files].sort());
    const open = String(files.find((f) => f.path === KIT.open)!.content);
    for (const part of KIT.excerpt) expect(open).toContain(part);
  });

  it("has every picture it links to", () => {
    for (const src of [DESIGN.component.src, DESIGN.sequence.src]) expect(existsSync(`public${src}`)).toBe(true);
    for (const m of SHOWCASE_MAPS)
      for (const t of ["light", "dark"]) {
        const svg = readFileSync(`public/showcase/${m.slug.split("/")[1]}-${t}.svg`, "utf8");
        expect(svg).toMatch(/^<svg/);
        expect(svg).not.toMatch(/<script|href="http/);
      }
  });

  it("answers every comparison row for every product", () => {
    for (const r of ROWS) expect(r.cells).toHaveLength(PRODUCTS.length);
  });
});
