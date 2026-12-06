import type { DesignSpec } from "@/lib/schemas";

/** A hand-checked design for "30-minute food and clothes delivery in Bangalore on ONDC" (buyer app role). */
export const ONDC_SPEC: DesignSpec = {
  title: "Bangalore 30-Minute ONDC Delivery",
  summary: "A buyer app on ONDC that finds nearby food and clothing sellers, places orders through Beckn, and enforces a 30-minute merchant-accept-to-drop promise.",
  requirements: {
    domain: "Quick-commerce ordering on the ONDC network (Beckn protocol)",
    systemRole: "The buyer app on ONDC. Sellers and logistics providers are other network participants.",
    essentials: ["Customer", "SellerApp", "CatalogService", "OrderService", "OrderDB"],
    functional: [
      { id: "F1", description: "Customer searches nearby food and clothing sellers", source: "explicit", priority: "must" },
      { id: "F2", description: "Customer places and pays for an order", source: "explicit", priority: "must" },
      { id: "F3", description: "Customer tracks the order live", source: "explicit", priority: "must" },
    ],
    constraints: [
      {
        id: "C1",
        description: "Deliver within 30 minutes",
        metric: "fulfilment time",
        startsAt: "merchant accepts the order (on_confirm)",
        endsAt: "order dropped at the customer",
        budget: "30 min",
        stages: ["prepare/pack ≤ 12 min", "rider assigned ≤ 3 min", "pickup and drop ≤ 15 min"],
        onBreach: "escalate to the seller, and cancel with a refund if it cannot be met",
        source: "explicit",
      },
    ],
    invariants: [],
    ambiguities: [
      {
        question: "When is payment taken?",
        options: ["Capture at order", "Pre-authorise at order, capture on acceptance"],
        choice: "Pre-authorise at order, capture on acceptance",
        reason: "Rejected orders cost nothing",
        impact: "high",
      },
    ],
    assumptions: [],
    domainRules: ["Beckn: confirm → on_confirm; callbacks arrive asynchronously"],
    outOfScope: ["Seller-side inventory management"],
  },
  goals: [
    { id: "F1", description: "Search nearby sellers", coveredBy: ["CatalogService"] },
    { id: "F2", description: "Place and pay for an order", coveredBy: ["OrderService", "PaymentGateway"] },
    { id: "F3", description: "Track the order", coveredBy: ["TrackingService"] },
    { id: "C1", description: "30-minute fulfilment", coveredBy: ["SlaMonitor"] },
  ],
  actors: [{ name: "Customer", description: "Orders food or clothes" }],
  externalSystems: [
    { name: "ONDCGateway", description: "Broadcasts search to sellers" },
    { name: "SellerApp", description: "Seller network participant" },
    { name: "PaymentGateway", description: "Pre-authorises and captures payments" },
  ],
  components: [
    { name: "CustomerApp", kind: "ui", responsibility: "Customer app", provides: [], requires: [] },
    { name: "CatalogService", kind: "service", responsibility: "Search", provides: ["CatalogAPI"], requires: [] },
    { name: "OrderService", kind: "service", responsibility: "Orders", provides: ["OrderAPI"], requires: [] },
    { name: "BecknAdapter", kind: "gateway", responsibility: "Signs and sends Beckn messages, receives callbacks", provides: ["BecknCallbackAPI"], requires: [] },
    { name: "TrackingService", kind: "service", responsibility: "Order status", provides: ["TrackingAPI"], requires: [] },
    { name: "SlaMonitor", kind: "worker", responsibility: "Watches stage deadlines", provides: [], requires: [] },
  ],
  dataStores: [
    { name: "OrderDB", kind: "database", holds: [] },
    { name: "SlaEvents", kind: "queue", holds: [] },
  ],
  dataEntities: [],
  interactions: [
    {
      name: "Place an order",
      kind: "primary",
      satisfies: ["F2", "C1"],
      steps: [
        { from: "Customer", to: "CustomerApp", message: "place order", async: false, reply: "order status" },
        { from: "CustomerApp", to: "OrderService", message: "createOrder(cart)", async: false, reply: "orderId" },
        { from: "OrderService", to: "PaymentGateway", message: "preAuthorise(amount)", async: false, reply: "authorised" },
        { from: "OrderService", to: "OrderDB", message: "save order (PENDING)", async: true },
        { from: "OrderService", to: "BecknAdapter", message: "confirm(order)", async: false, reply: "ACK" },
        { from: "BecknAdapter", to: "SellerApp", message: "confirm", async: true },
        { from: "SellerApp", to: "BecknAdapter", message: "on_confirm(accepted)", async: true },
        { from: "BecknAdapter", to: "OrderService", message: "orderAccepted", async: false, reply: "" },
        { from: "OrderService", to: "PaymentGateway", message: "capture", async: false, reply: "captured" },
        { from: "OrderService", to: "SlaEvents", message: "start 30-min clock", async: true },
        { from: "SlaEvents", to: "SlaMonitor", message: "deadline watch", async: true },
      ],
      alternatives: [
        {
          afterStep: 6,
          mainCondition: "seller accepts",
          condition: "seller rejects or no answer in 2 min",
          steps: [
            { from: "SellerApp", to: "BecknAdapter", message: "on_confirm(rejected)", async: true },
            { from: "BecknAdapter", to: "OrderService", message: "orderRejected", async: false, reply: "" },
            { from: "OrderService", to: "PaymentGateway", message: "release pre-authorisation", async: false, reply: "released" },
          ],
          outcome: "order cancelled, nothing charged",
        },
      ],
    },
    {
      name: "Search sellers",
      satisfies: ["F1"],
      steps: [
        { from: "Customer", to: "CustomerApp", message: "search 'biryani'", async: false, reply: "results" },
        { from: "CustomerApp", to: "CatalogService", message: "search(query, location)", async: false, reply: "sellers" },
        { from: "CatalogService", to: "BecknAdapter", message: "search", async: false, reply: "ACK" },
        { from: "BecknAdapter", to: "ONDCGateway", message: "search", async: true },
      ],
    },
    {
      name: "Track order",
      satisfies: ["F3"],
      steps: [
        { from: "Customer", to: "CustomerApp", message: "open tracking", async: false, reply: "live status" },
        { from: "CustomerApp", to: "TrackingService", message: "getStatus(orderId)", async: false, reply: "status, rider location" },
        { from: "TrackingService", to: "OrderDB", message: "read status", async: false, reply: "status" },
      ],
    },
  ],
  stateMachines: [],
  deployment: [],
  assumptions: [],
};
