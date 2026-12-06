import { describe, expect, it } from "vitest";
import { checkSpec, normalizeFlows, participantNames } from "@/lib/generation/specCheck";
import { MOCK_REQUIREMENTS, MOCK_SPEC } from "@/lib/llm/mock";
import type { DesignSpec } from "@/lib/schemas";
import { findMissing, requiredElements } from "@/lib/uml/coverage";
import { DIAGRAM_TYPES } from "@/lib/uml/types";
import {
  OTHER_GENERATORS,
  activityFromSpec,
  canDrawFromSpec,
  classFromSpec,
  communicationFromSpec,
  compositeFromSpec,
  packageFromSpec,
  deploymentFromSpec,
  stateFromSpec,
  timingFromSpec,
  usecaseFromSpec,
} from "@/lib/uml/fromSpecOther";
import { lintObjectDiagram } from "@/lib/uml/objectLint";
import { CAB_SPEC } from "./fixtures/cabSpec";
import { MAINTENANCE_SPEC, ONDC_RUN_SPEC } from "./fixtures/run3Specs";
import { componentFromSpec, sequenceFromSpec } from "@/lib/uml/fromSpec";
import { lintSequenceDiagram } from "@/lib/uml/sequenceLint";
import { lintComponentDiagram } from "@/lib/uml/componentLint";
import { ONDC_SPEC } from "./fixtures/ondcSpec";

const mock = (): DesignSpec => normalizeFlows({ ...structuredClone(MOCK_SPEC), requirements: MOCK_REQUIREMENTS }).spec;
const ondc = (): DesignSpec => normalizeFlows(ONDC_SPEC).spec;

/** Quoted names declared in a diagram ("Name" as Alias). */
const declared = (code: string) => [...code.matchAll(/"([^"]+)"\s+as\s/g)].map((m) => m[1]);

describe("other diagrams drawn from the design", () => {
  it("covers every type except object, and each one shows what coverage requires", () => {
    const types = Object.keys(OTHER_GENERATORS).sort();
    expect(types).toEqual(DIAGRAM_TYPES.filter((t) => !["object", "component", "sequence"].includes(t)).sort());
    for (const spec of [mock(), ondc()]) {
      for (const type of types) {
        if (!canDrawFromSpec(type, spec)) continue;
        const code = OTHER_GENERATORS[type as keyof typeof OTHER_GENERATORS](spec);
        expect(code.startsWith("@startuml") && code.endsWith("@enduml")).toBe(true);
        expect(findMissing(code, requiredElements(type as never, spec)), type).toEqual([]);
      }
    }
  });

  it("names only elements the design declares (no invented actors, parts or states)", () => {
    const spec = mock();
    const names = new Set(
      [
        ...spec.actors.map((a) => a.name),
        ...spec.components.map((c) => c.name),
        ...spec.dataStores.map((d) => d.name),
        ...spec.externalSystems.map((e) => e.name),
        ...spec.dataEntities.map((e) => e.name),
        ...spec.stateMachines.flatMap((m) => m.states),
        ...spec.deployment.map((d) => d.node),
      ].map((n) => n.toLowerCase()),
    );
    for (const gen of [usecaseFromSpec, classFromSpec, stateFromSpec, communicationFromSpec, deploymentFromSpec]) {
      const code = gen(spec);
      const allowed = (n: string) =>
        names.has(n.toLowerCase()) ||
        names.has(n.replace(/ \(.*\)$/, "").toLowerCase()) || // deployment node "Name (kind)"
        spec.goals.some((g) => g.description === n) || // use case ovals
        / system$/i.test(n); // the system boundary
      expect(declared(code).filter((n) => !allowed(n)), gen.name).toEqual([]);
    }
  });

  it("class diagram: status enum values are exactly the state machine's states", () => {
    const code = classFromSpec(mock());
    expect(code).toContain("status: CircularStatus");
    expect(code).toMatch(/enum CircularStatus \{\n  FETCHED\n  PARSED\n  ANALYZED\n  REVIEWED\n\}/);
    expect(code).toContain('"1" -- "0..*"');
  });

  it("state diagram: one start, events on transitions, final states end", () => {
    const code = stateFromSpec(mock());
    expect(code.match(/\[\*\] -->/g)).toHaveLength(1);
    expect(code).toContain("S_Fetched --> S_Parsed : clauses extracted");
    expect(code).toContain("S_Reviewed --> [*]");
  });

  it("timing follows the success path of the same lifecycle", () => {
    const code = timingFromSpec(mock());
    expect([...code.matchAll(/E is "([^"]+)"/g)].map((m) => m[1])).toEqual(["Fetched", "Parsed", "Analyzed", "Reviewed"]);
  });

  it("use case: actors link only to goals their flows deliver; no actor-to-actor lines", () => {
    const code = usecaseFromSpec(ondc());
    expect(code).toContain("A_Customer -- UC_F2");
    expect(code).toContain("UC_F2 -- X_PaymentGateway");
    expect(code).not.toContain("UC_F3 -- X_PaymentGateway");
    expect(code).not.toMatch(/A_\w+ -- A_/);
  });

  it("activity: every failure branch ends, the main path ends with the outcome", () => {
    const code = activityFromSpec(ondc());
    expect(code).toContain("if (seller rejects or no answer in 2 min?) then (yes)");
    expect(code.match(/\bstop\b/g)?.length).toBe(2);
    expect(code.indexOf("else (no)")).toBeGreaterThan(code.indexOf(":order cancelled, nothing charged;"));
  });

  it("communication numbers the main messages and labels the failure path", () => {
    const code = communicationFromSpec(mock());
    expect(code).toContain("1: fetchLatest()");
    expect(code).toMatch(/2a\.1 \[no new circulars\]/);
  });

  it("falls back to the model when the design section is empty", () => {
    const spec = ondc();
    expect(canDrawFromSpec("state", spec)).toBe(false);
    expect(canDrawFromSpec("timing", spec)).toBe(false);
    expect(canDrawFromSpec("deployment", spec)).toBe(false);
    expect(canDrawFromSpec("activity", spec)).toBe(true);
    expect(canDrawFromSpec("object", spec)).toBe(false);
  });
});

describe("design checks for state machines and deployment", () => {
  it("flags unreachable states, no final state, and unhosted parts", () => {
    const spec = mock();
    spec.stateMachines[0].states.push("Archived");
    spec.stateMachines[0].transitions.push({ from: "Reviewed", to: "Parsed", event: "reopened" });
    spec.deployment = spec.deployment.slice(0, 2);
    const issues = checkSpec(spec).join("\n");
    expect(issues).toMatch(/no transition reaches Archived/);
    expect(issues).toMatch(/Deployment hosts nowhere: ComplianceDB, ControlRegister/);

    const loop = mock();
    loop.stateMachines[0].transitions.push({ from: "Reviewed", to: "Fetched", event: "next cycle" });
    expect(checkSpec(loop).join("\n")).toMatch(/never ends/);
  });
});

describe("object diagram lint", () => {
  const spec = mock();
  it("accepts instances of declared entities joined by declared relations", () => {
    const code = `@startuml
object "c1 : Circular" as c1 { id = 7 }
object "cl1 : Clause" as cl1 { id = 3 }
c1 -- cl1
@enduml`;
    expect(lintObjectDiagram(code, spec)).toEqual([]);
  });
  it("flags unknown classes, missing classes, invented links and too many objects", () => {
    const code = `@startuml
object "s1 : Server" as s1
object c1
object "c2 : Circular" as c2
object "g1 : Gap" as g1
c2 -- g1
${Array.from({ length: 9 }, (_, n) => `object "x${n} : Clause" as x${n}`).join("\n")}
@enduml`;
    const issues = lintObjectDiagram(code, spec).join("\n");
    expect(issues).toMatch(/"Server", which is not an entity/);
    expect(issues).toMatch(/Object c1 names no entity/);
    expect(issues).toMatch(/joins a Circular and a Gap/);
    expect(issues).toMatch(/Too many objects \(13\)/);
  });
});

describe("activity lanes", () => {
  it("never invents a person: a scheduled flow starts in System, outcomes go to an actor in the flow", () => {
    const code = activityFromSpec(mock());
    expect(code).not.toContain("|User|");
    expect(code.split("\n").slice(0, 4).join("\n")).toMatch(/\|System\|\nstart/);
    expect(code).toContain("|ComplianceOfficer|");
  });
});

describe("cab design (from a real run)", () => {
  const cab = () => normalizeFlows(structuredClone(CAB_SPEC)).spec;

  it("keeps the matcher's 'offer ride' on the success path, after the no-driver split", () => {
    const flow = cab().interactions[0];
    expect(flow.alternatives![0].afterStep).toBe(4);
    expect(flow.steps[4].message).toBe("offer ride");
  });

  it("use case: the customer and the driver are linked only to their own goals", () => {
    const code = usecaseFromSpec(cab());
    expect(code).toContain("A_Customer -- UC_G1");
    expect(code).toContain("A_Driver -- UC_G2");
    expect(code).toContain("A_Customer -- UC_G3");
    expect(code).not.toContain("A_Driver -- UC_G1");
    expect(code).not.toContain("A_Customer -- UC_G2");
    expect(code).not.toContain("A_Driver -- UC_G3");
    expect(code).toContain('usecase "Allow a customer to request a ride" as');
  });

  it("class: one line per related pair of records", () => {
    expect(classFromSpec(cab()).match(/C_Ride\w* .*C_RideLocationUpdate|C_RideLocationUpdate .*C_Ride\b/g)).toHaveLength(1);
  });

  it("package, deployment, composite: a callback is not a second dependency (no cycles)", () => {
    const spec = cab();
    spec.components.push({ name: "DriverGateway", kind: "gateway", responsibility: "push to drivers", provides: [], requires: [] });
    spec.interactions[0].steps.push(S2("MatchingService", "DriverGateway", "push offer", true), S2("DriverGateway", "MatchingService", "driver answered", true));
    spec.deployment = [
      { node: "Backend", kind: "container", hosts: ["RideService", "MatchingService", "TrackingService"] },
      { node: "Edge", kind: "container", hosts: ["DriverGateway", "CustomerApp", "DriverApp"] },
      { node: "DB", kind: "managed", hosts: ["RideDatabase"] },
    ];
    expect(packageFromSpec(spec)).not.toMatch(/P3 \.\.> P1/);
    const dep = deploymentFromSpec(spec);
    expect(dep.match(/N_(Backend|Edge) -- N_(Backend|Edge)/g)).toHaveLength(1);
    const comp = compositeFromSpec(spec);
    expect(comp).toContain("MatchingService --> DriverGateway");
    expect(comp).not.toContain("DriverGateway --> MatchingService");
  });
});

function S2(from: string, to: string, message: string, async = false) {
  return { from, to, message, async, reply: "" };
}

describe("a person's alternative choice", () => {
  it("splits before the person acts, and a second clean-up pass keeps it there", () => {
    const spec = structuredClone(CAB_SPEC);
    spec.interactions[0].alternatives!.push({
      afterStep: 6,
      mainCondition: "driver accepts",
      condition: "driver rejects",
      steps: [S2("Driver", "DriverApp", "reject ride"), S2("DriverApp", "RideService", "cancel assignment")],
      outcome: "not accepted",
    });
    const once = normalizeFlows(spec).spec;
    const twice = normalizeFlows(once).spec;
    expect(twice.interactions[0]).toEqual(once.interactions[0]);
    const alt = twice.interactions[0].alternatives!.find((a) => a.condition === "driver rejects")!;
    expect(twice.interactions[0].steps[alt.afterStep].message).toBe("accept ride");
    expect(alt.steps[0].message).toBe("reject ride");
  });
});

describe("fixes from the ONDC and maintenance runs", () => {
  const ondcRun = () => normalizeFlows(structuredClone(ONDC_RUN_SPEC)).spec;
  const maint = () => normalizeFlows(structuredClone(MAINTENANCE_SPEC)).spec;

  it("use case (ONDC): the delivery partner and merchant are linked only to their own goals", () => {
    const code = usecaseFromSpec(ondcRun());
    expect(code).toContain("A_Buyer -- UC_G1");
    expect(code).toContain("UC_G2 -- X_Merchant");
    expect(code).toContain("UC_G3 -- X_DeliveryPartner");
    expect(code).not.toContain("UC_G1 -- X_DeliveryPartner");
    expect(code).not.toContain("UC_G1 -- X_Merchant");
    expect(code).not.toContain("UC_G3 -- X_Merchant");
  });

  it("use case (maintenance): only residents get SMS updates; the SMS provider only where SMS is sent", () => {
    const code = usecaseFromSpec(maint());
    expect(code).toContain("A_Resident -- UC_G1");
    expect(code).toContain("A_BuildingManager -- UC_G2");
    expect(code).toContain("A_Technician -- UC_G3");
    expect(code).toContain("A_Resident -- UC_G4");
    expect(code).not.toContain("A_BuildingManager -- UC_G4");
    expect(code).not.toContain("A_Technician -- UC_G4");
    expect(code).toContain("UC_G4 -- X_SmsProvider");
    expect(code).not.toContain("UC_G1 -- X_SmsProvider");
    expect(code).not.toContain("UC_G2 -- X_SmsProvider");
  });

  it("sequence: the deadline note says what happens when it is missed, and refers to the flow that watches it", () => {
    const code = sequenceFromSpec(maint());
    expect(code).toMatch(/note across : C1: 2 hours, from assignment sent to technician to technician responds\\nIf missed: Mark the request overdue/);
    expect(code).toContain("ref over SmsGateway, MainDatabase, SmsProvider : MonitorResponseDeadline (C1: when the limit is missed)");
    expect(sequenceFromSpec(ondcRun())).toContain("\\nIf missed: Stop promising 30 minutes");
  });

  it("the outcome is reported by whoever has it (hand-off before 'show completion')", () => {
    const steps = ondcRun().interactions[0].steps.map((x) => `${x.from} > ${x.to} : ${x.message}`);
    expect(steps.slice(-2)).toEqual([
      "Delivery Assignment Service > Catalog and Order Service : delivered",
      "Catalog and Order Service > BuyerApp : show completion",
    ]);
  });

  it("does not add a hand-off when the user is told by the part that has the result, or by a reply", () => {
    for (const spec of [cabLike(), maint(), normalizeFlows(ONDC_SPEC).spec, normalizeFlows({ ...structuredClone(MOCK_SPEC), requirements: MOCK_REQUIREMENTS }).spec]) {
      const again = normalizeFlows(spec);
      expect(again.notes.filter((n) => n.includes("now hands"))).toEqual([]);
    }
    const before = MAINTENANCE_SPEC.interactions[0].steps.length;
    expect(maint().interactions[0].steps.length).toBe(before);
  });

  it("all of these still render-check clean through the lints", () => {
    for (const spec of [ondcRun(), maint()]) {
      expect(lintSequenceDiagram(sequenceFromSpec(spec), known(spec))).toEqual([]);
      expect(lintComponentDiagram(componentFromSpec(spec), known(spec))).toEqual([]);
    }
  });
});

function cabLike() {
  return normalizeFlows(structuredClone(CAB_SPEC)).spec;
}
const known = (s: DesignSpec) => [...participantNames(s), ...s.components.flatMap((c) => c.provides)];

describe("use case: who does the goal", () => {
  it("picks the doer when the goal's text names two people, and keeps both on a shared goal with no app", () => {
    const maint = usecaseFromSpec(normalizeFlows(structuredClone(MAINTENANCE_SPEC)).spec);
    expect(maint).toContain("A_BuildingManager -- UC_G2");
    expect(maint).not.toContain("A_Technician -- UC_G2");
    const cab = usecaseFromSpec(normalizeFlows(structuredClone(CAB_SPEC)).spec);
    expect(cab).toContain("A_Customer -- UC_G4");
    expect(cab).toContain("A_Driver -- UC_G4");
  });
});

describe("deadline reference", () => {
  it("never points at an unrelated scheduled job", () => {
    const spec = normalizeFlows(structuredClone(MAINTENANCE_SPEC)).spec;
    const watcher = spec.interactions[1];
    watcher.satisfies = [];
    watcher.name = "NightlyReport";
    expect(sequenceFromSpec(spec)).not.toContain("ref over");
    watcher.name = "MonitorResponseDeadline";
    expect(sequenceFromSpec(spec)).toContain("ref over");
  });
});

describe("activity and communication keep async messages back to a caller", () => {
  it("draws callbacks ('confirm merchant', 'show completion') as steps, not as answers", () => {
    const spec = normalizeFlows(structuredClone(ONDC_RUN_SPEC)).spec;
    const act = activityFromSpec(spec);
    for (const m of ["confirm merchant", "confirm delivery done", "delivered", "show completion"]) expect(act).toContain(`:${m};`);
    expect(communicationFromSpec(spec)).toMatch(/\d+: confirm merchant/);
  });
});
