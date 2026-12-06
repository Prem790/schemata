import { describe, expect, it } from "vitest";
import type { TrainingRow } from "@/lib/db/store";
import { buildGroups, toJsonl, toTrajectory } from "@/lib/feedback/export";
import { attemptReward, automaticReward, combinedReward, humanScore } from "@/lib/feedback/reward";
import { runGeneration } from "@/lib/generation/orchestrator";
import { MockProvider } from "@/lib/llm/mock";
import type { JsonRequest, LlmProvider } from "@/lib/llm/provider";

const okRender = async () => ({ ok: true as const, svg: "<svg/>", ms: 1 });

describe("rewards", () => {
  it("scores diagrams from measured quality", () => {
    expect(automaticReward({ status: "ok", repairs: 0, missing: [], issues: [] })).toBe(1);
    expect(automaticReward({ status: "repaired", repairs: 2, missing: ["A"], issues: ["x"] })).toBe(0.55);
    expect(automaticReward({ status: "failed", repairs: 2, missing: [], issues: [] })).toBe(-1);
    expect(attemptReward({ error: "Syntax Error?" })).toBe(-1);
    // A clean drawing of a design the review still finds wrong is not a perfect diagram.
    expect(automaticReward({ status: "ok", repairs: 0, missing: [], issues: [], designIssues: 2 })).toBe(0.8);
    expect(attemptReward({ error: null, missing: ["A", "B"] })).toBe(0.8);
  });

  it("lets human ratings dominate when present", () => {
    expect(humanScore([])).toBeNull();
    expect(humanScore([1, -1, 1])).toBe(0.333);
    expect(combinedReward(1, null)).toBe(1);
    expect(combinedReward(1, -1)).toBe(-0.4); // looked fine to the checks, a user disagreed
    expect(combinedReward(0.55, 1)).toBe(0.865);
  });
});

function row(over: Partial<TrainingRow> = {}): TrainingRow {
  return {
    diagramId: crypto.randomUUID(),
    type: "sequence",
    status: "repaired",
    mode: "new",
    repairs: 1,
    missing: [],
    issues: [],
    designIssues: 0,
    latencyMs: 1200,
    attempts: [
      { code: "@startuml\nA -> \n@enduml", error: "Syntax Error?", stage: "render", request: { purpose: "diagram", system: "SYS", user: "Draw it", output: "@startuml\nA ->\n@enduml" } },
      { code: "@startuml\nA -> B\n@enduml", error: null, stage: "render", request: { purpose: "repair", system: "SYS", user: "Fix line 2", output: "@startuml\nA -> B\n@enduml" } },
    ],
    versionId: crypto.randomUUID(),
    versionNo: 1,
    lineNo: 1,
    conversationId: "c1",
    prompt: "EV charging",
    model: "gemini-x",
    promptVersion: "v3",
    createdAt: new Date().toISOString(),
    ratings: [],
    tags: [],
    comments: [],
    ...over,
  };
}

describe("ART export", () => {
  it("turns a diagram episode into a multi-turn trajectory with the exact prompts and outputs", () => {
    const t = toTrajectory(row({ ratings: [-1], tags: ["wrong-arrows"], comments: ["arrows reversed"] }))!;
    expect(t.messages_and_choices.map((m) => m.role)).toEqual(["system", "user", "assistant", "user", "assistant"]);
    expect(t.messages_and_choices[0].content).toBe("SYS");
    expect(JSON.parse(t.messages_and_choices[4].content)).toEqual({ plantuml: "@startuml\nA -> B\n@enduml" });
    expect(t.reward).toBe(combinedReward(automaticReward(row()), -1));
    expect(t.metrics).toMatchObject({ repairs: 1, rendered_first_try: 0, human_rating: -1, first_attempt_reward: -1 });
    expect(t.metadata).toMatchObject({ diagram_type: "sequence", rated: true, tags: ["wrong-arrows"], comments: ["arrows reversed"] });
  });

  it("groups by chat design and diagram type, and skips generations without recorded prompts", () => {
    const rows = [row(), row({ status: "ok", repairs: 0 }), row({ type: "component" }), row({ attempts: [{ code: "x", error: null, stage: "render" }] })];
    const { groups, skipped } = buildGroups(rows);
    expect(skipped).toBe(1);
    expect(groups.map((g) => [g.metadata.diagram_type, g.trajectories.length])).toEqual([
      ["sequence", 2],
      ["component", 1],
    ]);
    const lines = toJsonl(groups).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]).trajectories[0]).toHaveProperty("messages_and_choices");
  });
});

describe("generation records what the RL export needs", () => {
  function capturing() {
    const mock = new MockProvider();
    const calls: JsonRequest[] = [];
    const llm: LlmProvider = {
      name: "cap",
      model: "cap",
      async generateJson(req) {
        calls.push(req);
        return mock.generateJson(req);
      },
    };
    return { llm, calls };
  }

  it("stores the exact system/user prompt and the model's raw output on each attempt", async () => {
    const { llm, calls } = capturing();
    const result = await runGeneration("SEBI compliance", ["sequence"], { llm, render: okRender, emit: () => {} });
    const a = result.diagrams[0].attempts[0];
    const call = calls.find((c) => c.purpose === "diagram")!;
    expect(a.request).toMatchObject({ purpose: "diagram", system: call.system, user: call.user });
    expect(a.request?.output).toContain("@startuml");
  });

  it("shows earlier user feedback to the model when drawing that diagram type", async () => {
    const { llm, calls } = capturing();
    await runGeneration("SEBI compliance", ["sequence", "component"], { llm, render: okRender, emit: () => {} }, null, {
      feedbackHints: { sequence: ["arrows pointing the wrong way (flagged 3×)"] },
    });
    const seq = calls.find((c) => c.purpose === "diagram" && c.diagramType === "sequence")!;
    const comp = calls.find((c) => c.purpose === "diagram" && c.diagramType === "component")!;
    expect(seq.user).toContain("Users flagged these problems");
    expect(seq.user).toContain("arrows pointing the wrong way");
    expect(comp.user).not.toContain("Users flagged");
  });
});
