import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { CAB_SPEC } from "./fixtures/cabSpec";
import { ONDC_SPEC } from "./fixtures/ondcSpec";
import { MAINTENANCE_SPEC, ONDC_RUN_SPEC } from "./fixtures/run3Specs";
import type { DesignSpec } from "@/lib/schemas";
import { componentFromSpec, sequenceFromSpec } from "@/lib/uml/fromSpec";
import { OTHER_GENERATORS } from "@/lib/uml/fromSpecOther";
import { applyLayout } from "@/lib/uml/layout";
import type { DiagramType } from "@/lib/uml/types";
import { parseStructure } from "@/lib/export/puml";
import { MERMAID_TYPES, toMermaid } from "@/lib/export/mermaid";
import { DRAWIO_TYPES, toDrawio } from "@/lib/export/drawio";
import { toMarkdown } from "@/lib/export/markdown";
import { toPdf, winAnsi } from "@/lib/export/pdf";

// A 1×1 PNG standing in for the PlantUML server's images.
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"));
vi.mock("@/lib/uml/render", () => ({ renderPng: async () => PNG }));

const SPECS: Record<string, DesignSpec> = { cab: CAB_SPEC, ondc: ONDC_SPEC, ondcRun: ONDC_RUN_SPEC, maintenance: MAINTENANCE_SPEC };

/** Every code-drawn diagram for a design, as stored (with the layout settings). */
function drawAll(spec: DesignSpec): Record<string, string> {
  const raw: Record<string, string> = { component: componentFromSpec(spec), sequence: sequenceFromSpec(spec) };
  for (const [t, g] of Object.entries(OTHER_GENERATORS)) raw[t] = (g as (s: DesignSpec) => string)(spec);
  return Object.fromEntries(Object.entries(raw).map(([t, code]) => [t, applyLayout(code, t as DiagramType)]));
}

/** The element ids, edges and their ends in a draw.io file, checked the way draw.io reads them. */
function drawioCells(xml: string) {
  const vertices = [...xml.matchAll(/<mxCell id="([^"]+)" value="[^"]*" style="[^"]*" vertex="1"/g)].map((m) => m[1]);
  const edges = [...xml.matchAll(/edge="1" parent="1" source="([^"]+)" target="([^"]+)"/g)].map((m) => [m[1], m[2]]);
  return { vertices, edges };
}

describe("Mermaid and draw.io exports from the drawn PlantUML", () => {
  for (const [name, spec] of Object.entries(SPECS)) {
    const drawn = drawAll(spec);
    it(`${name}: every diagram Mermaid or draw.io can express is exported, with the same parts`, () => {
      for (const type of MERMAID_TYPES) {
        const code = drawn[type];
        const g = parseStructure(code);
        // Class and state diagrams of a design without entities or a lifecycle are empty: nothing to export.
        const empty = (type === "class" || type === "state") && !g?.nodes.length;
        const mm = toMermaid(type, code);
        if (empty) {
          expect(mm).toBeNull();
          continue;
        }
        expect(mm, `${name} ${type}`).toBeTruthy();
        // Every named box of the PlantUML diagram appears in the Mermaid one.
        for (const n of g?.nodes ?? []) if (n.shape !== "start" && n.shape !== "end") expect(mm).toContain(n.label.replace(/"/g, "#quot;").replace(/</g, "#lt;").replace(/>/g, "#gt;"));
      }
      for (const type of DRAWIO_TYPES) {
        const g = parseStructure(drawn[type])!;
        const xml = toDrawio(type, drawn[type]);
        if (!g.nodes.length) {
          expect(xml).toBeNull();
          continue;
        }
        const { vertices, edges } = drawioCells(xml!);
        // One shape per element, one connector per link, and every connector joins two shapes.
        expect(vertices.filter((v) => v.startsWith("n_"))).toHaveLength(g.nodes.length);
        expect(edges).toHaveLength(g.edges.length);
        for (const [a, b] of edges) expect(vertices).toContain(a), expect(vertices).toContain(b);
        // Labels are escaped: no raw markup inside an attribute.
        expect(xml).not.toMatch(/value="[^"]*</);
      }
    });
  }

  it("translates sequence messages, replies, async messages and failure branches", () => {
    const mm = toMermaid("sequence", drawAll(CAB_SPEC).sequence)!;
    expect(mm).toMatch(/^sequenceDiagram/);
    expect(mm).toContain("p_Customer->>p_CustomerApp: request ride");
    expect(mm).toContain("p_MatchingService-)p_DriverApp: offer ride"); // async
    expect(mm).toContain("p_MatchingService-->>p_RideService: assigned"); // reply
    expect(mm).toMatch(/alt no driver available[\s\S]*else driver found[\s\S]*end/);
  });

  it("turns the swimlane activity into a flowchart with a decision whose branches both end", () => {
    const mm = toMermaid("activity", drawAll(CAB_SPEC).activity)!;
    expect(mm).toContain('{"no driver available?"}');
    expect(mm).toMatch(/subgraph lane\d+\["System"\]/);
    expect(mm.match(/\(\["end"\]\)/g)).toHaveLength(2);
    expect(mm).toMatch(/-->\|"yes"\|/);
    expect(mm).toMatch(/-->\|"no"\|/);
  });

  it("offers nothing rather than guessing when a model-drawn diagram uses other syntax", () => {
    const modelDrawn = readFileSync("tests/fixtures/sebi-component-v3.puml", "utf8");
    expect(parseStructure(modelDrawn)).toBeNull();
    expect(toMermaid("component", modelDrawn)).toBeNull();
    expect(toDrawio("component", modelDrawn)).toBeNull();
    expect(toMermaid("usecase", drawAll(CAB_SPEC).usecase)).toBeNull(); // no Mermaid equivalent
  });

  it("keeps a name with quotes or brackets from breaking the Mermaid or draw.io file", () => {
    const code = '@startuml\ntitle T\n[Order "Fast" <Svc>] as A\ndatabase "DB & Co" as B\nA --> B : read "x" & <y>\n@enduml';
    const mm = toMermaid("component", code)!;
    expect(mm).toContain('n_A["Order #quot;Fast#quot; #lt;Svc#gt;"]');
    const xml = toDrawio("component", code)!;
    expect(xml).toContain("value=\"Order &quot;Fast&quot; &amp;lt;Svc&amp;gt;\"");
    expect(xml).toContain("DB &amp;amp; Co");
  });
});

describe("design document, PDF and ZIP", () => {
  const drawn = drawAll(CAB_SPEC);
  const diagrams = (["component", "sequence", "usecase"] as const).map((type, i) => ({
    id: `00000000-0000-4000-8000-00000000000${i}`,
    type,
    status: "ok" as const,
    plantuml: drawn[type],
    svg: "<svg xmlns='http://www.w3.org/2000/svg'/>",
    explanation: `About the ${type} diagram.`,
  }));
  const doc = { spec: CAB_SPEC, originalPrompt: "Build a cab-booking platform.", versionNo: 2, createdAt: "2026-12-13T10:00:00Z", diagrams };

  it("writes a Markdown design document: request, parts, flows, then each diagram", () => {
    const md = toMarkdown(doc);
    expect(md).toMatch(/^# Cab Booking Platform\n/);
    expect(md).toContain("> Build a cab-booking platform.");
    expect(md).toContain("## Components");
    expect(md).toContain("| RideService | service |");
    expect(md).toMatch(/1\. Customer → CustomerApp: request ride/);
    expect(md).toContain("**If no driver available:**");
    // Mermaid where it exists (GitHub draws it), PlantUML source otherwise.
    expect(md).toMatch(/### Sequence\n\nAbout the sequence diagram\.\n\n```mermaid\nsequenceDiagram/);
    expect(md).toMatch(/### Use case\n\nAbout the usecase diagram\.\n\n```plantuml\n@startuml/);
    // Inside the ZIP, diagrams are images next to the file.
    expect(toMarkdown(doc, { imageDir: "diagrams" })).toContain("![Component diagram](diagrams/component.svg)");
  });

  it("makes a PDF with a cover and one page per diagram", async () => {
    const pngs = new Map(diagrams.map((d) => [d.id, PNG]));
    const bytes = await toPdf(doc, pngs);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getTitle()).toBe("Cab Booking Platform");
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1 + diagrams.length);
  });

  it("keeps PDF text drawable: symbols become ASCII, other scripts are dropped instead of failing", async () => {
    expect(winAnsi("A → B ≤ 5 “ok” – done…")).toBe("A -> B <= 5 “ok” – done…");
    expect(winAnsi("Café 日本")).toBe("Café ");
    const pdf = await toPdf({ ...doc, spec: { ...CAB_SPEC, title: "Ride → 配車 app", summary: "✓ works" } }, new Map());
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it("zips the design document with every diagram file", async () => {
    const { versionFile } = await import("@/lib/export/files");
    const file = await versionFile({ id: "v", ownerId: "u", versionNo: 2, originalPrompt: doc.originalPrompt, spec: CAB_SPEC, createdAt: doc.createdAt, diagrams }, "zip");
    expect(file.filename).toBe("cab-booking-platform.zip");
    const files = unzipSync(file.body as Uint8Array);
    const names = Object.keys(files).sort();
    expect(names).toContain("cab-booking-platform/README.md");
    for (const ext of ["puml", "svg", "png", "mmd", "drawio"]) expect(names).toContain(`cab-booking-platform/diagrams/component.${ext}`);
    expect(names).not.toContain("cab-booking-platform/diagrams/usecase.mmd");
    expect(strFromU8(files["cab-booking-platform/README.md"])).toContain("# Cab Booking Platform");
  });
});
