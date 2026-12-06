// Supported UML diagram types, the aliases users may send, and per-type PlantUML guidance for the LLM.

export const DIAGRAM_TYPES = [
  "class",
  "object",
  "component",
  "composite-structure",
  "deployment",
  "package",
  "usecase",
  "activity",
  "state",
  "sequence",
  "communication",
  "interaction-overview",
  "timing",
  "profile",
] as const;

export type DiagramType = (typeof DIAGRAM_TYPES)[number];

const ALIASES: Record<string, DiagramType> = {
  sequential: "sequence",
  "sequence-diagram": "sequence",
  class: "class",
  "class-diagram": "class",
  object: "object",
  component: "component",
  components: "component",
  "component-diagram": "component",
  composite: "composite-structure",
  "composite-structure": "composite-structure",
  compositestructure: "composite-structure",
  deployment: "deployment",
  "deployment-diagram": "deployment",
  package: "package",
  packages: "package",
  usecase: "usecase",
  "use-case": "usecase",
  "use-cases": "usecase",
  activity: "activity",
  flow: "activity",
  flowchart: "activity",
  workflow: "activity",
  state: "state",
  "state-machine": "state",
  statemachine: "state",
  sequence: "sequence",
  communication: "communication",
  collaboration: "communication",
  "interaction-overview": "interaction-overview",
  interactionoverview: "interaction-overview",
  timing: "timing",
  profile: "profile",
  "uml-profile": "profile",
  umlprofile: "profile",
};

/** One plain sentence per type: how to read it. Shown under every diagram, so people new to UML can follow it. */
export const HOW_TO_READ: Record<DiagramType, string> = {
  class: "Boxes are the kinds of things the system stores, with their fields; lines show how they relate (a diamond means one is made of others, numbers say how many).",
  object: "A snapshot of real example data at one moment: each box is one concrete record with its actual values, and lines show which records point to which.",
  component: "Boxes are the parts of the software; a lollipop is a service a part offers, and a line into it means another part uses that service.",
  "composite-structure": "Shows what one part is built from inside: the inner parts, and the ports and connections they use to talk to each other.",
  deployment: "Shows where the software runs: 3D boxes are machines, servers or cloud services, and lines are the network connections between them.",
  package: "Folders group related parts of the system; dashed arrows show which group depends on which.",
  usecase: "Stick figures are users or outside systems; ovals inside the box are the things they can do with the system.",
  activity: "A flowchart of one process from the black start dot to the end: rounded boxes are steps, diamonds are decisions, and lanes show who does each step.",
  state: "Shows the stages one thing goes through (rounded boxes) and what event moves it from one stage to the next (labelled arrows).",
  sequence: "Read top to bottom: each column is a participant, and arrows are the messages they send, in time order; dashed arrows are replies.",
  communication: "The same messages as a sequence diagram, drawn as a network: numbers on the links give the order the messages happen in.",
  "interaction-overview": "A high-level flow where each step is a whole interaction; it shows the order and the decisions between them.",
  timing: "Read left to right along a time axis: each row is one participant, and the line shows which state it is in at each moment and when it changes.",
  profile: "Defines custom UML labels (stereotypes such as «service») and which kinds of elements they can be applied to.",
};

export const DIAGRAM_LABELS: Record<DiagramType, string> = {
  class: "Class",
  object: "Object",
  component: "Component",
  "composite-structure": "Composite structure",
  deployment: "Deployment",
  package: "Package",
  usecase: "Use case",
  activity: "Activity",
  state: "State machine",
  sequence: "Sequence",
  communication: "Communication",
  "interaction-overview": "Interaction overview",
  timing: "Timing",
  profile: "Profile",
};

/** One-line hints for the diagram picker, grouped the way UML groups them. */
export const DIAGRAM_GROUPS: { name: string; types: { type: DiagramType; hint: string }[] }[] = [
  {
    name: "Structure",
    types: [
      { type: "class", hint: "Domain model: classes, attributes, relations" },
      { type: "object", hint: "Example instances with real values" },
      { type: "component", hint: "Building blocks and their interfaces" },
      { type: "composite-structure", hint: "Internal parts and ports of the system" },
      { type: "deployment", hint: "Where each part runs" },
      { type: "package", hint: "Modules or layers and their dependencies" },
      { type: "profile", hint: "Custom stereotypes the other diagrams use" },
    ],
  },
  {
    name: "Behaviour",
    types: [
      { type: "usecase", hint: "Actors and what they can do" },
      { type: "activity", hint: "Workflow with decisions and lanes" },
      { type: "state", hint: "Lifecycle of the key entity" },
    ],
  },
  {
    name: "Interaction",
    types: [
      { type: "sequence", hint: "Messages over time in the main flow" },
      { type: "communication", hint: "Numbered messages between objects" },
      { type: "interaction-overview", hint: "How interactions fit together" },
      { type: "timing", hint: "State changes over time" },
    ],
  },
];

export type NormalizeResult =
  | { ok: true; types: DiagramType[] }
  | { ok: false; unknown: string[] };

/** Map user-supplied names ("sequential", "Use Case", "flowchart") to supported types, deduplicated. */
export function normalizeDiagramTypes(input: string[]): NormalizeResult {
  const types: DiagramType[] = [];
  const unknown: string[] = [];
  for (const raw of input) {
    const key = raw.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/-diagrams?$/, "");
    const mapped = ALIASES[key] ?? ALIASES[key.replace(/-/g, "")];
    if (!mapped) unknown.push(raw);
    else if (!types.includes(mapped)) types.push(mapped);
  }
  return unknown.length ? { ok: false, unknown } : { ok: true, types };
}

/**
 * Type-specific PlantUML rules and a short example for each type. The examples use a neutral
 * domain (online orders) so the model copies the notation, not the content.
 */
export const PLANTUML_GUIDE: Record<DiagramType, string> = {
  component: `UML component diagram. Show the system's building blocks and how they depend on each other THROUGH INTERFACES.
- Put the system's own components inside one boundary package with a short name that is NOT the title (e.g. package "Shop Platform" { ... }).
- Each component: [Name] as alias. Give "ui", "worker" and "scheduler" components a stereotype: [Name] <<ui>> as alias.
- Interfaces are the point of this diagram:
  * Declare each provided interface: () "Name" as iName, and attach it to its provider with a plain line: provider - iName.
  * Every consumer connects to the provider's interface, never to the provider component itself: consumer ..> iName : uses.
  * Every interface you declare must have at least one consumer. Do not declare interfaces nobody uses.
  * A component never "uses" its own interface. Actors use the UI's interface (Officer --> iWebUI) or the UI component directly if it has no interface.
- Queues and topics are declared with the queue keyword (queue "TelemetryQueue" as tq), never as an interface circle ().
  Draw producer --> tq : publishes and tq --> the consumer (or its interface) : delivers.
- Interfaces never point at anything: links go from a consumer to an interface, or join a provider to its interface.
- External systems go OUTSIDE the boundary: cloud "Name" as ext. Data stores: database "Name" as db, queue "Name" as q.
- A ui component never connects to a database, queue or external system. It reaches data only through a service interface.
- Draw every data store, queue and external system from the spec, and connect each one; nothing is left floating.
- A scheduler only triggers work (scheduler --> worker : triggers). It provides no interface of its own.
- Every component must connect to something. Arrows point from the caller to what it depends on.
Example:
@startuml
title Online Shop
actor Customer
package "Shop Platform" {
  [OrderUI] <<ui>> as ui
  [OrderService] as os
  [PaymentWorker] <<worker>> as pw
  () "WebUI" as iWeb
  () "OrdersAPI" as iOrders
  ui - iWeb
  os - iOrders
}
queue "PaymentQueue" as pq
cloud "PaymentGateway" as pay
database "OrdersDB" as db
Customer --> iWeb : places order
ui ..> iOrders : uses
os --> pq : publishes payment job
pq --> pw : delivers
pw --> pay : charge
os --> db : read/write
@enduml`,
  "composite-structure": `UML composite structure diagram (drawn with component syntax). Show the internal parts of the main system and how they are wired.
- One outer container: component "<System>" as sys { ... } with parts inside: [PartName] as p1.
- Ports on the boundary: portin "in" as pin and portout "out" as pout inside the container.
- Connect ports to parts and parts to each other with labelled connectors: pin --> p1 : request.
- External systems and data stores sit outside the container.`,
  deployment: `UML deployment diagram. Show where things run.
- Nodes for each runtime environment: node "Name" as n1 { ... } with each hosted component on its own line inside the braces (never on the same line as the brace).
- Data stores as database "Name"; external services as cloud "Name".
- Connections are labelled with the protocol: n1 --> db : JDBC / TLS, web --> api : HTTPS.
Example:
@startuml
node "Web (Vercel)" as web {
  [OrderUI]
}
node "API container" as api {
  [OrderService]
}
database "OrdersDB" as db
cloud "PaymentGateway" as pay
web --> api : HTTPS / JSON
api --> db : SQL over TLS
api --> pay : HTTPS
@enduml`,
  package: `UML package diagram. Group components into layers or modules and show dependencies between packages.
- package "Layer" as p1 { [ComponentA] [ComponentB] }
- Dependencies between packages: p1 ..> p2 : uses. Avoid cycles.`,
  class: `UML class diagram of the domain model.
- class Name { +attribute: Type ... +operation(): Type }. Every entity from the spec, with its attributes and sensible types.
- Use enum for fixed value sets (e.g. status).
- Relations with multiplicities and a label: A "1" *-- "many" B : contains (composition), A "1" --> "0..*" B : references, A <|-- B (inheritance).
Example:
@startuml
class Order {
  +id: UUID
  +status: OrderStatus
  +total(): Money
}
class OrderLine {
  +sku: String
  +qty: int
}
enum OrderStatus {
  PLACED
  PAID
  SHIPPED
}
Order "1" *-- "1..*" OrderLine : contains
Order --> OrderStatus
@enduml`,
  object: `UML object diagram: a concrete snapshot of example DATA at one moment.
- Show ONE realistic scenario as a short chain of linked records (e.g. one order -> its execution report -> the trade -> the updated position), with ids that match across the objects.
- Only data records: one instance per data entity of the spec, at most 10 objects in total. Do NOT draw services, workers, gateways, queues, databases or people: they belong in component and deployment diagrams.
- object "name : EntityType" as o1 { field = value }, with 3-5 key fields each (ids, the values that matter), not every attribute.
- Links between instances: o1 --> o2 : relation.`,
  usecase: `UML use case diagram.
- left to right direction. Actors outside: actor "Name" as a1. External systems that interact are also actors: actor "PaymentGateway" <<system>> as pay.
- One system boundary: rectangle "<System>" { usecase "Goal in verb form" as UC1 ... }. Use cases are user goals (verb + object), one per goal in the spec at least.
- Connect actors to use cases: a1 --> UC1. Use UC1 ..> UC2 : <<include>> and UC3 ..> UC1 : <<extend>> where it fits.`,
  activity: `UML activity diagram (new PlantUML syntax only).
- Use swimlanes for the responsible parts: |ComponentName| before the actions it performs.
- start, :Action;, if (condition?) then (yes) ... else (no) ... endif, fork / fork again / end fork for parallel work, repeat ... repeat while (more?) for loops, stop.
- Include error or empty-result branches, not just the happy path.
Example:
@startuml
|OrderUI|
start
:Submit order;
|OrderService|
:Validate order;
if (valid?) then (yes)
  :Charge payment;
  :Save order;
else (no)
  :Return validation errors;
endif
stop
@enduml`,
  state: `UML state machine diagram for the main entity's lifecycle.
- [*] --> FirstState, State1 --> State2 : event [guard] / action, LastState --> [*].
- Use every state from the spec's state machine. Add a failure or rejected state if the process can fail.
- Use composite states (state Processing { ... }) only when they help.`,
  sequence: `UML sequence diagram of the main flow.
- Declare every participant first, in order of appearance, with the right keyword: actor, participant, boundary (UI), control (services/workers), database (data stores), queue, and participant "X" as x <<external>> for external systems (the stereotype goes AFTER the alias).
- Messages: A -> B : call(args) for synchronous calls, A ->> B : event for asynchronous, B --> A : result for replies.
  Requests are always solid arrows (-> or ->>); dashed arrows (-->) are only for replies going back to the caller.
- Periodic or repeated messages go in a loop: loop every 30 seconds ... end.
- activate/deactivate the participant while it is working.
- Use alt ... else ... end only for the alternatives in the spec, loop ... end only for real repetition, and par only for independent concurrent work. Do not add fragments just to have them.
Example:
@startuml
actor Customer
boundary OrderUI
control OrderService
participant "PaymentGateway" as Pay <<external>>
database OrdersDB
Customer -> OrderUI : submit order
OrderUI -> OrderService : createOrder(cart)
activate OrderService
OrderService -> Pay : charge(amount)
alt payment ok
  Pay --> OrderService : approved
  OrderService -> OrdersDB : save(order)
  OrderService --> OrderUI : order confirmed
else payment declined
  Pay --> OrderService : declined
  OrderService --> OrderUI : show error
end
deactivate OrderService
@enduml`,
  communication: `UML communication diagram (drawn as objects with numbered messages on links).
- object "Name" as o1 for each participant of the main flow.
- Links carry numbered messages in order: o1 --> o2 : 1: request()\n4: result, o2 --> o3 : 2: query().
- Numbers must follow the order of the main interaction in the spec.`,
  "interaction-overview": `UML interaction overview diagram (drawn with activity syntax).
- start, then each node is a reference to an interaction: :ref Place order;
- Use if/else and fork to show how interactions are combined; stop at the end.`,
  timing: `UML timing diagram.
- Declare each participant ONCE: robust "Name" as R1 (a few named states) or concise "Name" as C1. Not both for the same participant.
- Keep it readable: at most 6-8 participants, the ones in the main flow.
- A time point is a line on its own ("@0", "@100"), followed by one line per participant that changes: R1 is "Waiting for data".
- Never put the time and the state on the same line ("@0 R1 is Idle" is invalid). Quote every state that has a space.
- Only list a participant at a time point when its state changes. Use realistic relative times (milliseconds for trading, seconds or minutes elsewhere).
Example:
robust "Order Router" as R1
concise "Exchange Gateway" as C1
@0
R1 is Idle
C1 is Ready
@100
R1 is "Routing order"
@250
C1 is "Order filled"`,
  profile: `UML profile diagram: defines the custom stereotypes this system's diagrams use, and which UML element each extends.
- One package marked as a profile: package "<System>Profile" <<profile>> { ... }.
- Metaclasses are the standard UML elements being extended, written with a quoted name and an alias:
  class "Component" as MComponent <<metaclass>>, class "Class" as MClass <<metaclass>>, class "Node" as MNode <<metaclass>>.
- Each stereotype is a class marked <<stereotype>> with 1-3 tagged values that make sense for it (e.g. a worker's trigger, an external system's protocol):
  class "Worker" as Worker <<stereotype>> { +trigger: String }.
- Connect every stereotype to the metaclass it extends, metaclass first so it sits on top: MComponent <|-- Worker : <<extension>>.
- Define exactly the stereotypes the design uses (ui, worker, scheduler, gateway, external, queue...), named in PascalCase. Do not list the system's components themselves.
Example:
@startuml
title Online Shop - UML Profile
package "ShopProfile" <<profile>> {
  class "Component" as MComponent <<metaclass>>
  class "Class" as MClass <<metaclass>>
  class "UI" as UI <<stereotype>> {
    +channel: String
  }
  class "Worker" as Worker <<stereotype>> {
    +trigger: String
    +retries: Integer
  }
  class "External" as External <<stereotype>> {
    +provider: String
    +protocol: String
  }
}
MComponent <|-- UI : <<extension>>
MComponent <|-- Worker : <<extension>>
MClass <|-- External : <<extension>>
@enduml`,
};
