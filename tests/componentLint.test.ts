import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { lintComponentDiagram, pruneUnusedInterfaces } from "@/lib/uml/componentLint";

const fixture = readFileSync(path.join(__dirname, "fixtures/sebi-component-v2.puml"), "utf8");

describe("lintComponentDiagram", () => {
  it("flags the problems found in the real SEBI component diagram", () => {
    const issues = lintComponentDiagram(fixture).join("\n");
    expect(issues).toMatch(/Interface GapAnalysisAPI is declared but no consumer/);
    expect(issues).toMatch(/ComplianceDashboardUi provides WebInterface but also "uses" it/);
    expect(issues).toMatch(/ComplianceDashboardUi connects directly to GapAnalysisService/);
    expect(issues).toMatch(/repeats the title/);
  });

  it("accepts a diagram wired through interfaces", () => {
    const code = `@startuml
title Shop
actor Customer
package "Platform" {
  [OrderUI] <<ui>> as ui
  [OrderService] as os
  () "UIPage" as iUi
  () "OrdersAPI" as iOrders
}
ui - iUi
os - iOrders
Customer --> iUi : browses
ui ..> iOrders : uses
@enduml`;
    expect(lintComponentDiagram(code)).toEqual([]);
  });
});

describe("component lint regression: v3 SEBI diagram", () => {
  const v3 = readFileSync("tests/fixtures/sebi-component-v3.puml", "utf8");

  it("passes the interface rules but flags the UI writing straight to the database", () => {
    const issues = lintComponentDiagram(v3);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/UI ComplianceUI connects directly to MainDatabase/);
  });

  it("is clean once the UI goes through a service", () => {
    expect(lintComponentDiagram(v3.replace("cui ..> db : reads/writes\n", ""))).toEqual([]);
  });

  it("flags floating elements", () => {
    const code = v3.replace('database "MainDatabase" as db', 'database "MainDatabase" as db\ndatabase "ExistingControlsStore" as ecs');
    expect(lintComponentDiagram(code).join("\n")).toMatch(/ExistingControlsStore is declared but not connected/);
  });
});

describe("UI facade rule", () => {
  const ui = (apis: string[]) =>
    `@startuml\npackage "P" {\n[AppUI] <<ui>> as ui\n${apis.map((a, i) => `[${a}Service] as s${i}\n() "${a}API" as i${i}\ns${i} - i${i}\nui ..> i${i} : uses`).join("\n")}\n}\n@enduml`;
  it("allows an interactive UI to call several business APIs", () => {
    expect(lintComponentDiagram(ui(["Restaurant", "Order", "Tracking"])).join("\n")).not.toMatch(/service interfaces/);
  });
  it("flags a UI that drives the processing pipeline", () => {
    expect(lintComponentDiagram(ui(["Parsing", "Extraction", "GapAnalysis"])).join("\n")).toMatch(/calls 3 service interfaces/);
  });
});

describe("queues drawn as interfaces", () => {
  // From a real run: the telemetry queue came out as an interface circle.
  const code = `@startuml
package "EV Platform" {
  [ChargerGateway] as cg
  [TelemetryWorker] <<worker>> as tw
  () "OCPPAPI" as iOcpp
  () "TelemetryJob" as tj
  cg - iOcpp
  cg --> tj : publishes
  tj ..> tw : delivers
  tw - tj
}
cloud "ChargerDevice" as dev
dev --> iOcpp : pushes telemetry
@enduml`;

  it("explains the real problem instead of a circular 'use its interface' message", () => {
    const issues = lintComponentDiagram(code).join("\n");
    expect(issues).toMatch(/TelemetryJob is drawn as an interface \(a circle\) but points at TelemetryWorker/);
    expect(issues).toMatch(/queue "TelemetryJob"/);
    expect(issues).not.toMatch(/connects directly to TelemetryWorker/);
  });

  it("is clean once it is a queue", () => {
    const fixed = code
      .replace('() "TelemetryJob" as tj', "")
      .replace("  tw - tj\n", "")
      .replace("tj ..> tw : delivers", "tj --> tw : delivers")
      .replace("@enduml", 'queue "TelemetryJob" as tj\n@enduml');
    expect(lintComponentDiagram(fixed)).toEqual([]);
  });
});

describe("pruneUnusedInterfaces", () => {
  // The pattern from real runs: the scheduler gets a TriggerAPI nobody calls.
  const code = `@startuml
title SEBI Compliance Monitoring Solution
package "Compliance Platform" {
  [CircularScheduler] <<scheduler>> as cs
  [IngestionWorker] <<worker>> as iw
  () "TriggerAPI" as iTrigger
  () "IngestionInterface" as iIngest
  cs - iTrigger
  iw - iIngest
  cs ..> iIngest : uses
}
@enduml`;

  it("removes an interface nobody uses, and the line attaching it, leaving the rest", () => {
    const { code: out, removed } = pruneUnusedInterfaces(code);
    expect(removed).toEqual(["TriggerAPI"]);
    expect(out).not.toContain("iTrigger");
    expect(out).toContain('() "IngestionInterface" as iIngest');
    expect(out).toContain("cs ..> iIngest : uses");
    expect(lintComponentDiagram(code).join("\n")).toMatch(/TriggerAPI is declared but no consumer/);
    expect(lintComponentDiagram(out)).toEqual([]);
  });

  it("leaves diagrams without unused interfaces untouched, and keeps queue-like circles for the lint to explain", () => {
    const v3 = readFileSync("tests/fixtures/sebi-component-v3.puml", "utf8");
    expect(pruneUnusedInterfaces(v3)).toEqual({ code: v3, removed: [] });
    const queueAsCircle = `@startuml\n[A] as a\n() "Jobs" as j\na --> j : publishes\nj ..> a : delivers\n@enduml`;
    expect(pruneUnusedInterfaces(queueAsCircle).removed).toEqual([]);
  });
});
