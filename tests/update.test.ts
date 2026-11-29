import { describe, expect, it } from "vitest";
import { type GenerationEvent, retitle, runGeneration } from "@/lib/generation/orchestrator";
import { type ParentContext, appendChange, designOverlap, diffSpecs, isNewSystem, mentionedTypes, planDiagrams } from "@/lib/generation/update";
import { MOCK_SPEC, MockProvider } from "@/lib/llm/mock";
import type { JsonRequest, LlmProvider } from "@/lib/llm/provider";
import type { DesignSpec } from "@/lib/schemas";

const okRender = async () => ({ ok: true as const, svg: "<svg>new</svg>", ms: 1 });

/** MOCK_SPEC plus an Alert entity stored in ComplianceDB: a change that only touches the domain model. */
function withAlerts(): DesignSpec {
  const s = structuredClone(MOCK_SPEC);
  s.dataEntities.push({ name: "Alert", attributes: ["id: UUID", "sentAt: Date"], relations: [{ target: "Gap", kind: "references", label: "about" }] });
  s.dataStores[0].holds.push("Alert");
  return s;
}

const CLASS_V1 = "@startuml\nclass Circular\nclass Clause\nclass Requirement\nclass Control\nclass Gap\nCircular --> Clause\n@enduml";
const CLASS_V2 = CLASS_V1.replace("@enduml", "class Alert\nAlert --> Gap\n@enduml");

function parent(): ParentContext {
  const d = (type: ParentContext["diagrams"][number]["type"], plantuml: string) => ({
    id: crypto.randomUUID(), type, status: "ok" as const, plantuml, svg: `<svg>${type} v1</svg>`, required: [], missing: [], issues: [],
  });
  return {
    versionId: crypto.randomUUID(),
    versionNo: 1,
    lineNo: 1,
    effectivePrompt: "A compliance monitoring system for SEBI circulars",
    spec: structuredClone(MOCK_SPEC),
    diagrams: [d("component", "@startuml\n[A]\n@enduml"), d("class", CLASS_V1), d("sequence", "@startuml\nA -> B\n@enduml")],
  };
}

describe("diffSpecs", () => {
  it("lists added, removed and changed elements", () => {
    const after = withAlerts();
    after.components = after.components.filter((c) => c.name !== "ImpactAssessor");
    after.components[0] = { ...after.components[0], responsibility: "Triggers a fetch every 15 minutes" };
    const diff = diffSpecs(MOCK_SPEC, after);
    expect(diff).toContain("+ entity Alert");
    expect(diff).toContain("− component ImpactAssessor");
    expect(diff).toContain("~ component IngestionScheduler");
    expect(diff).toContain("~ data store ComplianceDB");
  });

  it("is empty for an identical spec", () => {
    expect(diffSpecs(MOCK_SPEC, structuredClone(MOCK_SPEC))).toEqual([]);
  });
});

describe("mentionedTypes", () => {
  it("finds diagram types named in a message", () => {
    expect(mentionedTypes("The include arrow in the use case diagram is backwards")).toEqual(["usecase"]);
    expect(mentionedTypes("show retries in the sequence and the state machine")).toEqual(["state", "sequence"]);
    expect(mentionedTypes("add email alerts for high-impact gaps")).toEqual([]);
  });
});

describe("planDiagrams", () => {
  it("reuses diagrams whose part of the design didn't change and updates the rest", () => {
    const plan = planDiagrams(["component", "class", "sequence", "usecase"], parent(), withAlerts(), "add alerts");
    expect(plan.map((p) => [p.type, p.mode])).toEqual([
      ["component", "reuse"],
      ["class", "update"],
      ["sequence", "reuse"],
      ["usecase", "new"],
    ]);
  });

  it("updates a diagram the user named even if the design didn't change", () => {
    const plan = planDiagrams(["component", "sequence"], parent(), withAlerts(), "make the sequence show retries");
    expect(plan.find((p) => p.type === "sequence")?.mode).toBe("update");
  });

  it("updates every diagram when the design itself didn't change", () => {
    const plan = planDiagrams(["component", "class"], parent(), structuredClone(MOCK_SPEC), "use clearer labels");
    expect(plan.map((p) => p.mode)).toEqual(["update", "update"]);
  });
});

describe("runGeneration with a previous version (case 2)", () => {
  it("edits the spec, edits only the affected diagram and carries the rest over", async () => {
    const mock = new MockProvider();
    const calls: JsonRequest[] = [];
    const llm: LlmProvider & { calls: JsonRequest[] } = {
      name: "scripted",
      model: "scripted",
      calls,
      async generateJson(req) {
        calls.push(req);
        if (req.purpose === "spec") return { data: withAlerts(), tokensIn: 0, tokensOut: 0, ms: 1 };
        if (req.diagramType === "class") return { data: { plantuml: CLASS_V2 }, tokensIn: 0, tokensOut: 0, ms: 1 };
        return mock.generateJson(req);
      },
    };
    const events: GenerationEvent[] = [];
    const p = parent();
    const change = "Add email alerts for high-impact gaps";
    const result = await runGeneration(change, ["component", "class"], { llm, render: okRender, emit: (e) => events.push(e) }, p);

    // A quick "change or question?" check, one spec-update call that sees the old spec and the change, then one
    // diagram edit. No call for the component diagram.
    expect(calls.map((c) => [c.purpose, c.diagramType ?? null])).toEqual([
      ["intent", null],
      ["spec", null],
      ["diagram", "class"],
    ]);
    expect(calls[1].user).toContain("Current design spec");
    expect(calls[1].user).toContain(change);
    expect(calls[2].user).toContain("Current diagram");
    expect(calls[2].user).toContain("class Circular");

    const [component, cls] = result.diagrams;
    expect([component.mode, component.svg, component.sourceDiagramId]).toEqual(["reused", "<svg>component v1</svg>", p.diagrams[0].id]);
    expect([cls.mode, cls.status, cls.missing]).toEqual(["updated", "ok", []]);
    expect(result.changes).toContain("+ entity Alert");

    const spec = events.find((e) => e.event === "spec");
    expect(spec?.event === "spec" && spec.data.plan.map((x) => x.mode)).toEqual(["reuse", "update"]);
  });

  it("keeps the whole request history for prompts", () => {
    expect(appendChange("Build X", "add Y")).toBe("Build X\n\nRequested change: add Y");
  });
});

describe("comparison after a database round trip", () => {
  it("ignores object key order (Postgres jsonb reorders keys)", () => {
    const reordered = JSON.parse(
      JSON.stringify(MOCK_SPEC, (_k, v) =>
        v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v,
      ),
    );
    expect(diffSpecs(reordered, MOCK_SPEC)).toEqual([]);
    expect(planDiagrams(["component"], { ...parent(), spec: reordered }, structuredClone(MOCK_SPEC), "x").map((p) => p.mode)).toEqual(["update"]);
    // ↑ no design change at all → the request is applied to the diagram; with a real change elsewhere it is reused:
    expect(planDiagrams(["component"], { ...parent(), spec: reordered }, withAlerts(), "add alerts").map((p) => p.mode)).toEqual(["reuse"]);
  });
});

/** A small, unrelated design (hotel booking) to test new-system detection. */
function hotelSpec(): DesignSpec {
  return {
    title: "Hotel Booking",
    summary: "Guests search rooms and book them.",
    goals: [{ id: "G1", description: "Book a room", coveredBy: ["BookingService"] }],
    actors: [{ name: "Guest", description: "Books rooms" }],
    externalSystems: [{ name: "PaymentGateway", description: "Takes payments" }],
    components: [
      { name: "BookingUI", kind: "ui", responsibility: "Search and book", provides: [], requires: ["BookingAPI"] },
      { name: "BookingService", kind: "service", responsibility: "Bookings", provides: ["BookingAPI"], requires: ["HotelDB"] },
      { name: "RoomService", kind: "service", responsibility: "Rooms", provides: ["RoomAPI"], requires: ["HotelDB"] },
    ],
    dataStores: [{ name: "HotelDB", kind: "database", holds: ["Room", "Booking"] }],
    dataEntities: [
      { name: "Room", attributes: ["id: UUID"], relations: [] },
      { name: "Booking", attributes: ["id: UUID"], relations: [{ target: "Room", kind: "references", label: "for" }] },
    ],
    interactions: [
      {
        name: "Book",
        steps: [
          { from: "Guest", to: "BookingUI", message: "book", async: false },
          { from: "BookingUI", to: "BookingService", message: "create", async: false },
          { from: "BookingService", to: "RoomService", message: "hold room", async: false },
          { from: "BookingService", to: "HotelDB", message: "save", async: false },
          { from: "BookingService", to: "PaymentGateway", message: "charge", async: false },
        ],
      },
    ],
    stateMachines: [],
    deployment: [],
    assumptions: [],
  };
}

describe("new-system detection", () => {
  it("trusts the model only when the designs agree", () => {
    expect(isNewSystem("new_system", MOCK_SPEC, hotelSpec())).toBe(true);
    expect(isNewSystem("update", MOCK_SPEC, hotelSpec())).toBe(true); // claims update, shares nothing
    expect(isNewSystem("new_system", MOCK_SPEC, withAlerts())).toBe(false); // claims new, keeps everything
    expect(isNewSystem("update", MOCK_SPEC, withAlerts())).toBe(false);
    expect(designOverlap(MOCK_SPEC, withAlerts())).toBeGreaterThan(0.9);
    expect(designOverlap(MOCK_SPEC, hotelSpec())).toBe(0);
  });

  it("designs an unrelated request from scratch: no diff, every diagram new, old diagrams not used", async () => {
    const mock = new MockProvider();
    const calls: JsonRequest[] = [];
    const llm: LlmProvider = {
      name: "scripted",
      model: "scripted",
      async generateJson(req) {
        calls.push(req);
        if (req.purpose === "spec") return { data: { relation: "new_system", spec: hotelSpec() }, tokensIn: 0, tokensOut: 0, ms: 1 };
        return mock.generateJson(req);
      },
    };
    const events: GenerationEvent[] = [];
    const result = await runGeneration("Build a hotel booking system", ["component", "class"], { llm, render: okRender, emit: (e) => events.push(e) }, parent());

    const spec = events.find((e) => e.event === "spec");
    expect(spec?.event === "spec" && [spec.data.relation, spec.data.changes, spec.data.plan.map((p) => p.mode)]).toEqual([
      "new_system",
      [],
      ["new", "new"],
    ]);
    expect(result.diagrams.map((d) => d.mode)).toEqual(["new", "new"]);
    const diagramCalls = calls.filter((c) => c.purpose === "diagram");
    expect(diagramCalls.every((c) => !c.user.includes("Current diagram") && !c.user.includes("SEBI"))).toBe(true);
  });
});

describe("several designs in one chat (design lines)", () => {
  const ev = (): ParentContext => ({ ...parent(), versionNo: 3, lineNo: 1 });
  const hotel = (): ParentContext => ({ ...parent(), versionId: crypto.randomUUID(), versionNo: 5, lineNo: 2, effectivePrompt: "Build a hotel booking system", spec: hotelSpec() });

  function routed(design: number) {
    const mock = new MockProvider();
    const calls: JsonRequest[] = [];
    const llm: LlmProvider = {
      name: "scripted",
      model: "scripted",
      async generateJson(req) {
        calls.push(req);
        if (req.purpose === "route") return { data: { design }, tokensIn: 0, tokensOut: 0, ms: 1 };
        if (req.purpose === "spec" && req.user.includes("Current design spec")) {
          const current = JSON.parse(/Current design spec \(JSON\):\n([\s\S]*?)\n\nRequested change/.exec(req.user)![1]);
          return { data: { relation: "update", spec: current }, tokensIn: 0, tokensOut: 0, ms: 1 };
        }
        return mock.generateJson(req);
      },
    };
    return { llm, calls };
  }
  const specEvent = (events: GenerationEvent[]) => {
    const e = events.find((x) => x.event === "spec");
    return e?.event === "spec" ? e.data : null;
  };

  it("goes back to an earlier design when the message is about it", async () => {
    const { llm, calls } = routed(1);
    const events: GenerationEvent[] = [];
    await runGeneration("Add an idle fee for cars left plugged in", ["component"], { llm, render: okRender, emit: (e) => events.push(e) }, [ev(), hotel()]);
    const data = specEvent(events)!;
    expect([data.relation, data.lineNo, data.parentVersionNo]).toEqual(["update", 1, 3]);
    expect(calls[0].purpose).toBe("route");
    expect(calls[0].user).toContain("1. SEBI Circular Compliance Monitor (latest v3)");
    expect(calls[0].user).toContain("2. Hotel Booking (latest v5)");
    // The update call sees the EV (line 1) design, not the hotel one.
    expect(calls[1].user).toContain("SEBI Circular Compliance Monitor");
    expect(calls[1].user).not.toContain("Hotel Booking");
  });

  it("starts a third line for a different system", async () => {
    const { llm } = routed(0);
    const events: GenerationEvent[] = [];
    await runGeneration("Build a school timetable planner", ["component"], { llm, render: okRender, emit: (e) => events.push(e) }, [ev(), hotel()]);
    const data = specEvent(events)!;
    expect([data.relation, data.lineNo, data.parentVersionNo]).toEqual(["new_system", 3, null]);
  });

  it("falls back to the most recent design if routing answers nonsense", async () => {
    const { llm } = routed(42);
    const events: GenerationEvent[] = [];
    await runGeneration("add loyalty points", ["component"], { llm, render: okRender, emit: (e) => events.push(e) }, [ev(), hotel()]);
    expect([specEvent(events)!.lineNo, specEvent(events)!.parentVersionNo]).toEqual([2, 5]);
  });

  it("skips the routing call when the chat has only one design", async () => {
    const { llm, calls } = routed(1);
    await runGeneration("add idle fees", ["component"], { llm, render: okRender, emit: () => {} }, [ev()]);
    expect(calls.some((c) => c.purpose === "route")).toBe(false);
  });
});

describe("questions and reused diagrams", () => {
  it("answers a question about the design in text and redraws nothing", async () => {
    const calls: JsonRequest[] = [];
    const mock = new MockProvider();
    const llm: LlmProvider = { name: "s", model: "s", generateJson: (r) => (calls.push(r), mock.generateJson(r)) };
    const events: GenerationEvent[] = [];
    const p = parent();
    const result = await runGeneration("Could you explain the class diagram you drew?", ["component", "class"], { llm, render: okRender, emit: (e) => events.push(e) }, p);
    expect(calls.map((c) => c.purpose)).toEqual(["intent"]);
    // The model sees the code of the diagram the question is about.
    expect(calls[0].user).toContain("class Circular");
    expect(result.diagrams).toEqual([]);
    expect(result.answer).toContain("explain the class diagram");
    const answer = events.find((e) => e.event === "answer");
    expect(answer?.event === "answer" && answer.data.parentVersionNo).toBe(1);
    expect(events.at(-1)?.event).toBe("done");
  });

  it("treats a request phrased as a question as a change", async () => {
    const calls: JsonRequest[] = [];
    const mock = new MockProvider();
    const llm: LlmProvider = { name: "s", model: "s", generateJson: (r) => (calls.push(r), mock.generateJson(r)) };
    const result = await runGeneration("Why is there no cache? Add one", ["component"], { llm, render: okRender, emit: () => {} }, parent());
    expect(calls.map((c) => c.purpose).slice(0, 2)).toEqual(["intent", "spec"]);
    expect(result.diagrams).toHaveLength(1);
  });

  it("gives a reused diagram the design's new title without a model call", () => {
    const code = "@startuml\ntitle Brazilian HFT System - Object Diagram\nobject a\n@enduml";
    expect(retitle(code, "Brazilian HFT System", "Cross-Region HFT System")).toContain("title Cross-Region HFT System - Object Diagram");
    expect(retitle(code, "Something else", "New")).toBe(code);
  });

  it("re-renders a reused diagram whose title changed, and keeps its explanation", async () => {
    const mock = new MockProvider();
    const p = parent();
    p.diagrams[0] = { ...p.diagrams[0], plantuml: `@startuml\ntitle ${p.spec.title}\n[A]\n@enduml`, explanation: "Shows the parts." };
    const renamed = { ...withAlerts(), title: "SEBI Compliance Hub" };
    const llm: LlmProvider = {
      name: "s",
      model: "s",
      generateJson: (r) => (r.purpose === "spec" ? Promise.resolve({ data: renamed, tokensIn: 0, tokensOut: 0, ms: 1 }) : mock.generateJson(r)),
    };
    const result = await runGeneration("Add email alerts for high-impact gaps", ["component"], { llm, render: okRender, emit: () => {} }, p);
    const [component] = result.diagrams;
    expect([component.mode, component.svg, component.explanation]).toEqual(["reused", "<svg>new</svg>", "Shows the parts."]);
    expect(component.plantuml).toContain("title SEBI Compliance Hub");
  });
});
