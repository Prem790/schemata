import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildKit } from "@/lib/export/buildkit";
import { githubUrl, parseRepoName } from "@/lib/repo/names";
import { ANSWER } from "@/lib/showcase/answer";
import { PRODUCTS, ROWS } from "@/lib/showcase/compare";
import { DESIGN, KIT } from "@/lib/showcase/design";
import { SHOWCASE_MAPS, SHOWCASE_REPO } from "@/lib/showcase/list";
import { ARROW_FRAME, BUILT_IN, type Box, makeShowcase } from "@/lib/showcase/map";
import saved from "@/lib/showcase/requests.json";
import { componentFromSpec, sequenceFromSpec } from "@/lib/uml/fromSpec";
import { CAB_SPEC } from "./fixtures/cabSpec";

const { map: MAP, steps: STEPS, legs: LEGS, layers: LAYERS, cited: CITED, solid, dotted } = BUILT_IN;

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
    expect(solid.file).toBeTruthy();
    expect(dotted.file).toBeNull();
  });

  describe("arrow close-ups", () => {
    type Data = Parameters<typeof makeShowcase>[0];
    const data = saved as unknown as Data;
    const idOf = (label: string) => data.graph.parts.find((p) => p.label === label)!.id;
    const [from, to] = [idOf(solid.from), idOf(solid.to)];

    /** The saved map with the arrow read from the code drawn between two boxes at these places. */
    const closeUp = (a: Box, b: Box, points: { x: number; y: number }[], label: Box) => {
      const layout = structuredClone(data.layout);
      Object.assign(layout.parts[from], a);
      Object.assign(layout.parts[to], b);
      Object.assign(layout.edges.find((e) => e.from === from && e.to === to)!, { points, label });
      const made = makeShowcase({ ...data, layout })!;
      expect([made.solid.from, made.solid.to]).toEqual([solid.from, solid.to]);
      return made.solid.view;
    };
    /** What a frame of this shape shows of a view it fills (preserveAspectRatio "xMidYMid slice"). */
    const shown = (v: Box, shape: number): Box => {
      const width = Math.min(v.width, v.height * shape);
      const height = Math.min(v.height, v.width / shape);
      return { x: v.x + (v.width - width) / 2, y: v.y + (v.height - height) / 2, width, height };
    };
    const expectAllShown = (view: Box, boxes: Box[]) => {
      for (const shape of [ARROW_FRAME.narrowest, 1.35, 1.55, 2, ARROW_FRAME.widest]) {
        const s = shown(view, shape);
        for (const b of boxes) {
          expect(b.x).toBeGreaterThanOrEqual(s.x);
          expect(b.y).toBeGreaterThanOrEqual(s.y);
          expect(b.x + b.width).toBeLessThanOrEqual(s.x + s.width);
          expect(b.y + b.height).toBeLessThanOrEqual(s.y + s.height);
        }
      }
    };

    it("shows both boxes and the label of a horizontal arrow", () => {
      const [a, b, label] = [
        { x: 100, y: 300, width: 180, height: 54 },
        { x: 620, y: 300, width: 180, height: 54 },
        { x: 400, y: 318, width: 100, height: 18 },
      ];
      expectAllShown(closeUp(a, b, [{ x: 280, y: 327 }, { x: 620, y: 327 }], label), [a, b, label]);
    });

    it("shows both boxes and the label of a vertical arrow, also when the label is wider than they are", () => {
      const [a, b, label] = [
        { x: 300, y: 100, width: 160, height: 54 },
        { x: 300, y: 520, width: 160, height: 54 },
        { x: 250, y: 330, width: 260, height: 18 },
      ];
      expectAllShown(closeUp(a, b, [{ x: 380, y: 154 }, { x: 380, y: 520 }], label), [a, b, label]);
    });
  });

  it("turns down a live map that would leave a hole in the page", () => {
    const data = saved as unknown as Parameters<typeof makeShowcase>[0];
    expect(makeShowcase(data)).not.toBeNull();
    expect(makeShowcase({ ...data, flow: { ...data.flow, steps: data.flow.steps.slice(0, 3) } })).toBeNull();
    expect(makeShowcase({ ...data, flow: { ...data.flow, steps: [...data.flow.steps, { ...data.flow.steps[0], part: "gone" }] } })).toBeNull();
    expect(makeShowcase({ ...data, graph: { ...data.graph, edges: data.graph.edges.filter((e) => e.source === "code") } })).toBeNull();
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
