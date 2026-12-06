import { describe, expect, it } from "vitest";
import { designStatus } from "@/lib/generation/orchestrator";
import { checkSpec, normalizeFlows, participantNames, pruneUnused } from "@/lib/generation/specCheck";
import { MOCK_SPEC } from "@/lib/llm/mock";
import type { DesignSpec } from "@/lib/schemas";
import { lintComponentDiagram } from "@/lib/uml/componentLint";
import { componentFromSpec, sequenceFromSpec } from "@/lib/uml/fromSpec";
import { lintSequenceDiagram } from "@/lib/uml/sequenceLint";
import { ONDC_SPEC } from "./fixtures/ondcSpec";

const known = (s: DesignSpec) => [...participantNames(s), ...s.components.flatMap((c) => c.provides)];
const ondc = () => normalizeFlows(ONDC_SPEC).spec;

describe("sequence diagram drawn from the design", () => {
  it("declares only design elements, and passes the sequence lint", () => {
    const spec = ondc();
    const code = sequenceFromSpec(spec);
    expect(lintSequenceDiagram(code, known(spec))).toEqual([]);
    expect(code).toContain('database "OrderDB" as OrderDB');
    expect(code).toContain('queue "SlaEvents" as SlaEvents');
    expect(code).toContain('participant "SellerApp" as SellerApp <<external>>');
    expect(code).not.toMatch(/activate (SellerApp|OrderDB|PaymentGateway|Customer)\b/); // no bars on others' systems
  });

  it("draws only the primary scenario, titled after it", () => {
    const code = sequenceFromSpec(ondc());
    expect(code).toContain("title Bangalore 30-Minute ONDC Delivery: Place an order");
    expect(code).not.toContain("TrackingService"); // other flows shape the component diagram, not this one
    expect(code).toContain("hide footbox");
  });

  it("puts people on the left and outside parties on the right", () => {
    const decl = sequenceFromSpec(ondc()).split("\n").filter((l) => /^(actor|boundary|control|database|queue|collections|participant) /.test(l));
    expect(decl[0]).toMatch(/^actor "Customer"/);
    expect(decl[1]).toMatch(/^boundary "CustomerApp"/);
    expect(decl.slice(-2).every((l) => l.includes("<<external>>"))).toBe(true);
  });

  it("hides obvious replies, treats a step back to the caller as the reply, and pushes to a UI", () => {
    const spec = ondc();
    const flow = spec.interactions[0];
    flow.steps[2].reply = "ok"; // preAuthorise: trivial reply, not drawn
    flow.steps.splice(3, 0, { from: "OrderService", to: "CustomerApp", message: "show payment status", async: false, reply: "" });
    flow.alternatives![0].afterStep += 1;
    const code = sequenceFromSpec(spec);
    expect(code).not.toContain("PaymentGateway --> OrderService : ok");
    // OrderService was called by CustomerApp, so "show payment status" is OrderService's answer, not a new call.
    expect(code).toContain("OrderService --> CustomerApp : show payment status");
    expect(code).not.toContain("OrderService -> CustomerApp");
  });

  it("never reuses a success reply on a failure path", () => {
    const code = sequenceFromSpec(ondc());
    const rejected = code.slice(code.indexOf("alt seller rejects"), code.indexOf("else seller accepts"));
    expect(rejected).not.toContain(": orderId");
    expect(rejected).not.toContain(": order status");
  });

  it("returns replies to the caller once the callee's own work is done", () => {
    const code = sequenceFromSpec(ondc());
    const lines = code.split("\n");
    const call = lines.indexOf("OrderService -> PaymentGateway : preAuthorise(amount)");
    expect(lines[call + 1]).toBe("PaymentGateway --> OrderService : authorised");
    // The customer's request is answered after the order service returns, not before.
    expect(lines.indexOf("CustomerApp --> Customer : order status")).toBeGreaterThan(lines.indexOf("OrderService --> CustomerApp : orderId"));
  });

  it("draws the failure branch first under its own condition, and the main path under else", () => {
    const code = sequenceFromSpec(ondc());
    const block = code.slice(code.indexOf("alt seller rejects or no answer in 2 min"), code.indexOf("\nend"));
    expect(block.length).toBeGreaterThan(0);
    const rejected = block.slice(0, block.indexOf("else seller accepts"));
    expect(rejected).toContain("release pre-authorisation");
    expect(rejected).not.toContain("capture"); // the main path's later steps never leak into the branch
    expect(rejected).toContain("order cancelled, nothing charged");
    expect(block.slice(block.indexOf("else seller accepts"))).toContain("capture");
  });

  it("never labels the main path with a failure (when the model swaps the labels)", () => {
    const spec = ondc();
    spec.interactions[0].alternatives![0].mainCondition = "seller cannot accept";
    const code = sequenceFromSpec(spec);
    expect(code).toContain("alt seller rejects or no answer in 2 min");
    expect(code).toContain("else otherwise");
    expect(code).not.toContain("seller cannot accept");
  });

  it("does not print an open call's success reply inside a failure branch", () => {
    // The pattern from a real run: the outside party rejects, and the branch then answers the customer. The gateway's
    // main-path reply ("assignment accepted") must not appear on the rejection path.
    const spec = ondc();
    const flow = spec.interactions[0];
    flow.steps[4].reply = "assignment accepted";
    // Branch right after the call to the adapter, while it is still open; the branch answers the app directly.
    flow.alternatives = [
      {
        afterStep: 5,
        mainCondition: "seller accepts",
        condition: "seller rejects",
        steps: [{ from: "OrderService", to: "CustomerApp", message: "order rejected", async: false, reply: "" }],
        outcome: "order not placed",
      },
    ];
    const code = sequenceFromSpec(spec);
    const rejected = code.slice(code.indexOf("alt seller rejects"), code.indexOf("else seller accepts"));
    expect(rejected).not.toContain("assignment accepted");
    expect(rejected).toContain("OrderService --> CustomerApp : order rejected");
  });

  it("uses async arrows for queue and protocol messages, and never for database writes", () => {
    const code = sequenceFromSpec(ondc());
    expect(code).toContain("OrderService ->> SlaEvents : start 30-min clock");
    expect(code).toContain("SellerApp ->> BecknAdapter : on_confirm(accepted)");
    expect(code).toContain("OrderService -> OrderDB : save order (PENDING)"); // was async in the design; normalized
  });
});

describe("component diagram drawn from the design", () => {
  it("passes the component lint, including 'nothing outside the design'", () => {
    const spec = ondc();
    expect(lintComponentDiagram(componentFromSpec(spec), known(spec))).toEqual([]);
    expect(lintComponentDiagram(componentFromSpec(MOCK_SPEC), known(MOCK_SPEC))).toEqual([]);
  });

  it("has exactly one dependency per pair that exchanges messages in the flows", () => {
    const code = componentFromSpec(ondc());
    expect(code).toContain("CustomerApp ..> I_OrderService : createOrder");
    expect(code).toContain("OrderService --> SlaEvents : publishes: start 30-min clock");
    expect(code).toContain("SlaEvents --> SlaMonitor : delivers: deadline watch");
    expect(code).toContain("SellerApp ..> I_BecknAdapter : callback: on_confirm");
    expect(code).not.toMatch(/SellerApp --> ONDCGateway/); // traffic between other companies' systems isn't ours
    expect(code.match(/^OrderService --> PaymentGateway/gm)).toHaveLength(1);
  });

  it("keeps the system boundary name different from the title", () => {
    const code = componentFromSpec(ondc());
    expect(code).toMatch(/package "Bangalore 30-Minute ONDC system"/);
  });
});

describe("normalizeFlows", () => {
  it("recomputes requires from the messages each component sends", () => {
    const spec = ondc();
    const order = spec.components.find((c) => c.name === "OrderService")!;
    expect(order.requires).toEqual(["PaymentGateway", "OrderDB", "BecknCallbackAPI", "SlaEvents"]);
    expect(spec.components.find((c) => c.name === "CustomerApp")!.requires).toEqual(["OrderAPI", "CatalogAPI", "TrackingAPI"]);
  });

  it("drops replies on async messages", () => {
    const spec = structuredClone(ONDC_SPEC);
    spec.interactions[0].steps[5].reply = "ack";
    expect(normalizeFlows(spec).spec.interactions[0].steps[5].reply).toBe("");
  });
});

describe("design checks for requirements and flows", () => {
  it("accepts the hand-checked ONDC design", () => {
    expect(checkSpec(ondc())).toEqual([]);
  });

  it("flags a requirement with no flow and a constraint with no breach path", () => {
    const spec = ondc();
    spec.interactions = spec.interactions.filter((i) => i.name !== "Track order");
    spec.interactions[0].alternatives = [];
    const issues = checkSpec(spec).join("\n");
    expect(issues).toContain("Requirement F3");
    expect(issues).toContain("Constraint C1");
    expect(issues).toContain("no breach path");
  });

  it("flags a queue nobody consumes, a sender nothing triggered, and a data store that sends", () => {
    const spec = ondc();
    spec.interactions[0].steps = spec.interactions[0].steps.filter((s) => s.from !== "SlaEvents");
    spec.interactions[2].steps.push({ from: "SlaMonitor", to: "TrackingService", message: "dispatch started", async: false, reply: "" });
    spec.interactions[2].steps.push({ from: "OrderDB", to: "TrackingService", message: "status changed", async: true, reply: "" });
    const issues = checkSpec(spec).join("\n");
    expect(issues).toContain('Queue "SlaEvents" has no consumer');
    expect(issues).toContain("nothing called or triggered SlaMonitor");
    expect(issues).toContain('data store "OrderDB" sends');
  });
});

describe("invariants, primary flow and design status", () => {
  it("flags an invariant no flow enforces, and more than one primary flow", () => {
    const spec = ondc();
    spec.requirements!.invariants = [{ id: "I1", rule: "An order is never charged twice", why: "retries" }];
    spec.interactions[1].kind = "primary";
    const issues = checkSpec(spec).join("\n");
    expect(issues).toContain("Invariant I1");
    expect(issues).toContain("Exactly one flow must be the primary");
  });

  it("draws the primary flow even when another flow is longer", () => {
    const spec = ondc();
    spec.interactions[0].kind = "supporting";
    spec.interactions[2].kind = "primary";
    const code = sequenceFromSpec(spec);
    expect(code).toContain(": Track order");
  });

  it("labels the design honestly", () => {
    const high = { severity: "high" as const, problem: "p", fix: "f" };
    const medium = { severity: "medium" as const, problem: "p", fix: "f" };
    expect(designStatus(0, { open: [] })).toBe("validated");
    expect(designStatus(0, { open: [medium] })).toBe("warnings");
    expect(designStatus(0, { open: [high] })).toBe("open_problems");
    expect(designStatus(2, { open: [] })).toBe("open_problems");
    expect(designStatus(0)).toBe("checked");
  });
});

describe("component dependencies, clean-up and people", () => {
  it("draws traffic between outside parties, so every party in the flows appears", () => {
    const spec = ondc();
    spec.interactions[1].steps.push({ from: "ONDCGateway", to: "SellerApp", message: "search", async: true, reply: "" });
    const code = componentFromSpec(normalizeFlows(spec).spec);
    expect(code).toContain("ONDCGateway --> SellerApp : search");
  });

  it("does not turn replies or pushes to a UI into dependencies", () => {
    const spec = ondc();
    spec.interactions[2].steps.push({ from: "TrackingService", to: "CustomerApp", message: "push live status", async: true, reply: "" });
    const code = componentFromSpec(normalizeFlows(spec).spec);
    expect(code).not.toMatch(/TrackingService \S+> I?_?CustomerApp/);
  });

  it("keeps a callback forwarded to a service as a dependency (it is new work, not a reply)", () => {
    expect(componentFromSpec(ondc())).toContain("BecknAdapter ..> I_OrderService : orderAccepted");
  });

  it("cuts arrow labels to the first short clause", () => {
    const spec = ondc();
    spec.interactions[0].steps[2].message = "Validate item availability, merchant coverage, and zone eligibility";
    expect(componentFromSpec(normalizeFlows(spec).spec)).toContain("OrderService --> PaymentGateway : Validate item availability");
  });

  it("removes parts no flow uses, but keeps essentials and people", () => {
    const spec = ondc();
    spec.components.push({ name: "DeliveryAllocator", kind: "service", responsibility: "x", provides: [], requires: [] });
    spec.dataStores.push({ name: "PromiseCache", kind: "cache", holds: [] });
    spec.actors.push({ name: "Admin", description: "x" });
    const { spec: out, notes } = pruneUnused(spec);
    expect(out.components.map((c) => c.name)).not.toContain("DeliveryAllocator");
    expect(out.dataStores.map((d) => d.name)).not.toContain("PromiseCache");
    expect(out.actors.map((a) => a.name)).toContain("Admin");
    expect(notes[0]).toContain("DeliveryAllocator");
    expect(checkSpec(out)).toEqual([]);
  });

  it("accepts goal ids in satisfies", () => {
    const spec = ondc();
    spec.interactions[2].satisfies = ["F3"];
    spec.goals.push({ id: "G9", description: "extra", coveredBy: ["TrackingService"] });
    spec.interactions[2].satisfies.push("G9");
    expect(checkSpec(spec).join("\n")).not.toContain("no requirement has that id");
  });

  it("flags a person who acts before anything reached them", () => {
    const spec = ondc();
    spec.actors.push({ name: "Rider", description: "delivers" });
    spec.interactions[0].steps.push({ from: "Rider", to: "Customer", message: "hand over order", async: true, reply: "" });
    expect(checkSpec(spec).join("\n")).toContain("nothing reached Rider");
  });
});

describe("branch timing, outside parties, infrastructure and gateways", () => {
  it("moves a branch that answers before its request to just after the request", () => {
    const spec = structuredClone(ONDC_SPEC);
    // Branch placed one step too early: the rejection comes from SellerApp, which step 6 only contacts later.
    spec.interactions[0].alternatives![0].afterStep = 4;
    const { spec: out, notes } = normalizeFlows(spec);
    expect(out.interactions[0].alternatives![0].afterStep).toBe(6);
    expect(notes.join(" ")).toContain("now starts after SellerApp is contacted");
  });

  it("flags an outside party that answers before anything contacted it", () => {
    const spec = ondc();
    spec.interactions[2].steps.push({ from: "SellerApp", to: "BecknAdapter", message: "status update", async: true, reply: "" });
    expect(checkSpec(spec).join("\n")).toContain("before anything in this flow contacted SellerApp");
  });

  it("removes unused infrastructure even when listed as essential, but keeps unused essential parties", () => {
    const spec = ondc();
    spec.dataStores.push({ name: "CatalogCache", kind: "cache", holds: [] });
    spec.externalSystems.push({ name: "ONDC Network", description: "x" });
    spec.requirements!.essentials.push("CatalogCache", "ONDC Network");
    const { spec: out } = pruneUnused(spec);
    expect(out.dataStores.map((d) => d.name)).not.toContain("CatalogCache");
    expect(out.requirements!.essentials).not.toContain("CatalogCache");
    expect(out.externalSystems.map((e) => e.name)).toContain("ONDC Network");
    expect(checkSpec(out).join("\n")).toContain('Essential "ONDC Network" is declared but never takes part');
  });

  it("flags a gateway that never talks to an outside party", () => {
    const spec = ondc();
    spec.components.push({ name: "MerchantGateway", kind: "gateway", responsibility: "x", provides: [], requires: [] });
    spec.interactions[0].alternatives![0].steps.push({ from: "OrderService", to: "MerchantGateway", message: "cancel fulfillment", async: false, reply: "" });
    expect(checkSpec(spec).join("\n")).toContain('Gateway "MerchantGateway" never talks to an outside party');
  });
});

describe("final pass: names, branch placement, deadline, no activation bars", () => {
  it("maps a near-miss name to the declared one (Customer vs Customers)", () => {
    const spec = structuredClone(ONDC_SPEC);
    spec.actors[0].name = "Customers";
    const { spec: out, notes } = normalizeFlows(spec);
    expect(out.interactions[0].steps[0].from).toBe("Customers");
    expect(notes.join(" ")).toContain('"Customer" in the flows is the declared "Customers"');
    expect(lintSequenceDiagram(sequenceFromSpec(out), known(out))).toEqual([]);
  });

  it("starts a branch before the answer it replaces, not after it", () => {
    const spec = structuredClone(ONDC_SPEC);
    const flow = spec.interactions[0];
    // Main path: ask the payment gateway, get "authorised", then a branch where the gateway says "declined".
    flow.alternatives = [
      {
        afterStep: 4,
        mainCondition: "authorised",
        condition: "payment declined",
        steps: [
          { from: "PaymentGateway", to: "OrderService", message: "declined", async: false, reply: "" },
          { from: "OrderService", to: "CustomerApp", message: "payment failed", async: false, reply: "" },
        ],
        outcome: "order not placed",
      },
    ];
    flow.steps.splice(3, 0, { from: "PaymentGateway", to: "OrderService", message: "authorised", async: false, reply: "" });
    const { spec: out, notes } = normalizeFlows(spec);
    expect(out.interactions[0].alternatives![0].afterStep).toBe(3);
    expect(notes.join(" ")).toContain("replaces PaymentGateway's answer");
  });

  it("draws no activation bars, shows each time limit up front, and declares stray names", () => {
    const spec = ondc();
    spec.interactions[0].steps.push({ from: "OrderService", to: "Ghost Service", message: "ping", async: true, reply: "" });
    const code = sequenceFromSpec(spec);
    expect(code).not.toMatch(/^(activate|deactivate) /m);
    expect(code).toContain("note across : C1: 30 min, from merchant accepts the order (on_confirm) to order dropped at the customer");
    expect(code).toContain('participant "Ghost Service" as X_GhostService <<external>>');
  });
});

describe("sequence causality across domains", () => {
  const S = (from: string, to: string, message: string, async = false, reply = "") => ({ from, to, message, async, reply });

  it("pending calls answer with the failure when a branch takes over", () => {
    const spec = ondc();
    // Branch right after the payment request is sent (no answer yet); the branch handles the decline itself.
    spec.interactions[0].alternatives = [
      { afterStep: 3, mainCondition: "authorised", condition: "payment declined", steps: [S("OrderService", "CustomerApp", "show payment failed")], outcome: "no order" },
    ];
    const code = sequenceFromSpec(spec);
    const branch = code.slice(code.indexOf("alt payment declined"), code.indexOf("else authorised"));
    expect(branch).toContain("PaymentGateway --> OrderService : payment declined");
  });

  it("ends the main path by telling the user the flow's outcome, not an early reply", () => {
    const spec = ondc();
    spec.interactions[2].kind = "primary";
    spec.interactions[0].kind = "supporting";
    spec.interactions[2].outcome = "live status shown";
    spec.interactions[2].steps[0].reply = "request received";
    expect(sequenceFromSpec(spec)).toContain("CustomerApp --> Customer : live status shown");
  });

  it("splits before two alternative requests (accept vs reject), with the person's action", () => {
    const spec = structuredClone(ONDC_SPEC);
    spec.actors.push({ name: "Driver", description: "drives" });
    spec.components.push({ name: "DriverApp", kind: "ui", responsibility: "x", provides: [], requires: [] });
    spec.interactions[2].steps = [
      S("Driver", "DriverApp", "accept ride"),
      S("DriverApp", "OrderService", "accept ride", false, "assigned"),
      S("OrderService", "OrderDB", "assign driver"),
    ];
    spec.interactions[2].alternatives = [
      { afterStep: 2, mainCondition: "driver accepts", condition: "driver rejects", steps: [S("DriverApp", "OrderService", "reject ride")], outcome: "ride offered to another driver" },
    ];
    const { spec: out } = normalizeFlows(spec);
    expect(out.interactions[2].alternatives![0].afterStep).toBe(0);
  });

  it("moves shared requests before the branch and opens it with the outside party's answer", () => {
    const spec = structuredClone(ONDC_SPEC);
    // Branch placed before the order is sent to the seller (which only the success path did).
    spec.interactions[0].alternatives![0].afterStep = 5;
    spec.interactions[0].alternatives![0].steps = [S("BecknAdapter", "OrderService", "orderRejected")];
    const { spec: out } = normalizeFlows(spec);
    const alt = out.interactions[0].alternatives![0];
    expect(alt.afterStep).toBe(6); // after "BecknAdapter ->> SellerApp : confirm"
    expect(alt.steps[0]).toMatchObject({ from: "SellerApp", to: "BecknAdapter", message: "seller rejects or no answer in 2 min", async: true });
  });

  it("moves processing after the data it needs arrives", () => {
    const spec = structuredClone(ONDC_SPEC);
    spec.interactions[2].steps = [
      S("Customer", "CustomerApp", "open tracking"),
      S("CustomerApp", "TrackingService", "get status"),
      S("TrackingService", "OrderDB", "read status"),
      S("TrackingService", "TrackingService", "compute ETA"),
      S("OrderDB", "TrackingService", "status"),
    ];
    const { spec: out } = normalizeFlows(spec);
    expect(out.interactions[2].steps.map((x) => x.message).slice(2)).toEqual(["read status", "status", "compute ETA"]);
  });

  it("treats a name listed as both a component and a store as a store", () => {
    const spec = structuredClone(ONDC_SPEC);
    spec.components.push({ name: "OrderDB", kind: "service", responsibility: "x", provides: ["OrderStoreAPI"], requires: [] });
    const { spec: out } = normalizeFlows(spec);
    expect(out.components.map((c) => c.name)).not.toContain("OrderDB");
    expect(checkSpec(out).join("\n")).not.toContain("used for more than one element");
    expect(sequenceFromSpec(out)).toContain('database "OrderDB" as OrderDB');
  });

  it("draws an interface circle only when two or more parts use it", () => {
    const code = componentFromSpec(ondc());
    expect(code).not.toContain("I_TrackingService"); // only CustomerApp uses it
    expect(code).toContain("CustomerApp ..> TrackingService : getStatus");
    expect(code).toContain("I_OrderService"); // CustomerApp and BecknAdapter both use it
  });

  it("flags a primary flow with no failure branch", () => {
    const spec = ondc();
    spec.interactions[0].alternatives = [];
    expect(checkSpec(spec).join("\n")).toContain("has no failure branch");
  });
});

describe("final fixes from the five-domain runs", () => {
  const S = (from: string, to: string, message: string, async = false, reply = "") => ({ from, to, message, async, reply });
  const base = (): DesignSpec => ({
    title: "Movie Tickets",
    summary: "",
    goals: [{ id: "G1", description: "book", coveredBy: ["BookingService"] }],
    actors: [{ name: "Moviegoer", description: "" }],
    externalSystems: [
      { name: "CinemaSystem", description: "seats" },
      { name: "PaymentNetwork", description: "cards" },
    ],
    components: [
      { name: "BookingUi", kind: "ui", responsibility: "", provides: [], requires: [] },
      { name: "BookingService", kind: "service", responsibility: "", provides: ["BookingAPI"], requires: [] },
      { name: "CinemaGateway", kind: "gateway", responsibility: "", provides: [], requires: [] },
      { name: "PaymentGateway", kind: "gateway", responsibility: "", provides: [], requires: [] },
    ],
    dataStores: [{ name: "BookingDB", kind: "database", holds: [] }],
    dataEntities: [],
    interactions: [
      {
        name: "Book",
        kind: "primary",
        satisfies: ["G1"],
        steps: [
          S("Moviegoer", "BookingUi", "pick seats"),
          S("BookingUi", "BookingService", "start booking"),
          S("BookingService", "BookingDB", "save draft"),
          S("BookingService", "CinemaGateway", "reserve seats"),
          S("CinemaGateway", "CinemaSystem", "reserve seats"),
          S("CinemaSystem", "CinemaGateway", "reserved"),
          S("CinemaGateway", "BookingService", "reserved"),
          S("BookingService", "PaymentGateway", "charge card"),
          S("PaymentGateway", "PaymentNetwork", "charge card"),
          S("PaymentNetwork", "PaymentGateway", "approved"),
          S("PaymentGateway", "BookingService", "approved"),
          S("BookingService", "BookingDB", "mark paid"),
        ],
        alternatives: [
          // As a real run wrote them: the branches repeat the request instead of answering it.
          { afterStep: 3, mainCondition: "seats reserved", condition: "seats already taken", steps: [S("CinemaGateway", "CinemaSystem", "reject reserve"), S("CinemaSystem", "CinemaGateway", "already taken"), S("BookingService", "BookingUi", "show seats taken")], outcome: "no booking" },
          { afterStep: 8, mainCondition: "payment approved", condition: "payment rejected", steps: [S("PaymentGateway", "PaymentNetwork", "reject charge"), S("PaymentNetwork", "PaymentGateway", "declined"), S("BookingService", "CinemaGateway", "release seats")], outcome: "seats released" },
        ],
      },
    ],
    stateMachines: [],
    deployment: [],
    assumptions: [],
  });

  it("turns a branch that repeats a later request into a different answer to that request", () => {
    const { spec } = normalizeFlows(base());
    const [seats, pay] = spec.interactions[0].alternatives!;
    expect(seats.afterStep).toBe(5); // after "CinemaGateway -> CinemaSystem : reserve seats"
    expect(seats.steps[0].message).toBe("already taken");
    expect(pay.afterStep).toBe(9); // after "PaymentGateway -> PaymentNetwork : charge card"
    expect(pay.steps[0].message).toBe("declined");
    const code = sequenceFromSpec(spec);
    expect(code).not.toContain("reject reserve");
    expect(code).not.toContain("BookingDB --> BookingService : seats already taken"); // no failure label on a database
  });

  it("moves answers the branch doesn't involve before it (the file arrives before extraction can fail)", () => {
    const spec = base();
    spec.interactions[0].alternatives = [
      { afterStep: 5, mainCondition: "ok", condition: "card check fails", steps: [S("BookingService", "BookingUi", "show failure")], outcome: "no booking" },
    ];
    // Branch placed right after the cinema request; the cinema's and gateway's answers come first in both paths.
    const { spec: out } = normalizeFlows(spec);
    expect(out.interactions[0].alternatives![0].afterStep).toBe(7);
  });

  it("labels the main path 'otherwise' when another branch follows inside it", () => {
    const code = sequenceFromSpec(normalizeFlows(base()).spec);
    const first = code.split("\n").find((l) => l.startsWith("else "));
    expect(first).toBe("else otherwise");
  });

  it("drops essentials that name no element instead of reporting them", () => {
    const spec = ondc();
    spec.requirements!.essentials.push("Availability and booking service");
    const { spec: out, notes } = normalizeFlows(spec);
    expect(out.requirements!.essentials).not.toContain("Availability and booking service");
    expect(notes.join(" ")).toContain("Essentials that name no element were dropped");
  });
});

describe("lints for model-drawn diagrams", () => {
  it("component: catches an alias that was never declared (it becomes a stray box)", () => {
    const code = "@startuml\n[DispatchWorker] as ddw\ndatabase \"OrderDB\" as db\nnddw --> db : writes\n@enduml";
    expect(lintComponentDiagram(code).join("\n")).toContain('"nddw" is used in a link but never declared');
  });

  it("sequence: catches undeclared and unused participants, replies to non-callers, async database writes, invented parts", () => {
    const code = [
      "@startuml",
      "control OrderService",
      "control DispatchWorker",
      "database OrderDB",
      "entity Merchant",
      "OrderService ->> OrderDB : save",
      "DispatchWorker --> OrderService : dispatch started",
      "OrderService -> OpsAgent : review",
      "@enduml",
    ].join("\n");
    const issues = lintSequenceDiagram(code, ["OrderService", "DispatchWorker", "OrderDB", "Merchant"]).join("\n");
    expect(issues).toContain('"OpsAgent" sends or receives messages but is never declared');
    expect(issues).toContain("Merchant is declared but never sends or receives");
    expect(issues).toContain("DispatchWorker sends a reply to OrderService, but OrderService never called it");
    expect(issues).toContain("asynchronous message to database OrderDB");
  });
});
