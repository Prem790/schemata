import { describe, expect, it } from "vitest";
import type { DesignSpec } from "@/lib/schemas";
import { checkSpec, normalizeFlows } from "@/lib/generation/specCheck";
import { meaningful, sequenceFromSpec, shortOutcome } from "@/lib/uml/fromSpec";

const S = (from: string, to: string, message: string, async = false, reply = "") => ({ from, to, message, async, reply });

// Shaped like the movie-booking eval run (5 Dec): the seat failure was drawn before the request to the cinema.
const movie = (): DesignSpec => ({
  title: "Movie Booking",
  summary: "",
  goals: [],
  assumptions: [],
  actors: [{ name: "Moviegoer", description: "" }],
  externalSystems: [{ name: "CinemaSeatInventory", description: "" }],
  components: [
    { name: "MovieBookingUI", kind: "ui", responsibility: "", provides: [], requires: [] },
    { name: "BookingService", kind: "service", responsibility: "", provides: ["BookingAPI"], requires: [] },
    { name: "SeatInventoryGateway", kind: "gateway", responsibility: "", provides: [], requires: [] },
  ],
  dataStores: [{ name: "BookingDatabase", kind: "database", holds: [] }],
  dataEntities: [],
  stateMachines: [],
  deployment: [],
  interactions: [
    {
      name: "Book",
      kind: "primary",
      outcome: "The booking is confirmed, the seats are reserved, and the Moviegoer receives the ticket.",
      steps: [
        S("Moviegoer", "MovieBookingUI", "choose seats", false, "selection captured"),
        S("MovieBookingUI", "BookingService", "create booking"),
        S("BookingService", "BookingDatabase", "save draft"),
        S("BookingService", "SeatInventoryGateway", "hold seats", false, "reserved or already taken"),
        S("SeatInventoryGateway", "CinemaSeatInventory", "reserve seats", false, "reserved or already taken"),
        S("BookingService", "BookingDatabase", "mark confirmed"),
      ],
      alternatives: [
        {
          afterStep: 4,
          mainCondition: "seats reserved",
          condition: "seats already taken",
          outcome: "booking failed",
          steps: [S("BookingService", "BookingDatabase", "mark failed"), S("BookingService", "MovieBookingUI", "show seat failure", true)],
        },
      ],
    },
  ],
});

describe("flow fixes from the 5 Dec eval runs", () => {
  it("splits after the gateway forwards the request, so the failure follows the request that causes it", () => {
    const { spec } = normalizeFlows(movie());
    expect(spec.interactions[0].alternatives![0].afterStep).toBe(5);
    const code = sequenceFromSpec(spec);
    expect(code.indexOf("SeatInventoryGateway -> CinemaSeatInventory : reserve seats")).toBeLessThan(code.indexOf("alt seats already taken"));
    expect(code).toContain("CinemaSeatInventory --> SeatInventoryGateway : seats already taken");
  });

  it("keeps only the success answer on the main path", () => {
    const code = sequenceFromSpec(normalizeFlows(movie()).spec);
    expect(code).not.toContain("reserved or already taken");
    expect(code).toContain("SeatInventoryGateway --> BookingService : reserved");
  });

  it("drops acknowledgements and shortens outcomes", () => {
    const code = sequenceFromSpec(normalizeFlows(movie()).spec);
    expect(code).not.toContain("selection captured");
    expect(code).toContain("MovieBookingUI --> Moviegoer : The booking is confirmed\n");
    expect(meaningful("rejection chosen")).toBe("");
    expect(meaningful("track request sent")).toBe("");
    expect(meaningful("order confirmed, ETA")).toBe("order confirmed, ETA");
    expect(shortOutcome("Ride is completed and the customer can see the completed status.")).toBe("Ride is completed");
  });

  it("turns a gateway that talks to no outside party into a service instead of leaving an open problem", () => {
    const spec = movie();
    spec.externalSystems = [];
    spec.interactions[0].steps.splice(4, 1);
    const { spec: out, notes } = normalizeFlows(spec);
    expect(out.components.find((c) => c.name === "SeatInventoryService")?.kind).toBe("service");
    expect(out.interactions[0].steps.some((s) => s.to === "SeatInventoryService")).toBe(true);
    expect(notes.join(" ")).toContain("not a gateway");
    expect(checkSpec(out).filter((i) => i.includes("Gateway"))).toEqual([]);
  });
});

// Shaped like the delivery run of 6 Dec: callbacks from the courier, a push to the app at the end.
const delivery = (): DesignSpec => ({
  title: "Delivery",
  summary: "",
  goals: [],
  assumptions: [],
  actors: [{ name: "Customer", description: "" }],
  externalSystems: [{ name: "Seller", description: "" }],
  components: [
    { name: "CustomerApp", kind: "ui", responsibility: "", provides: [], requires: [] },
    { name: "OrderService", kind: "service", responsibility: "", provides: ["OrderAPI"], requires: [] },
    { name: "SellerGateway", kind: "gateway", responsibility: "", provides: [], requires: [] },
  ],
  dataStores: [{ name: "OrderDB", kind: "database", holds: [] }],
  dataEntities: [],
  stateMachines: [],
  deployment: [],
  requirements: {
    domain: "", systemRole: "", essentials: [], functional: [], invariants: [], ambiguities: [], assumptions: [], domainRules: [], outOfScope: [],
    constraints: [{ id: "C1", description: "", metric: "", startsAt: "order placed", endsAt: "delivered", budget: "30 minutes", stages: [], source: "explicit",
      onBreach: "If the 30-minute window is at risk, the platform must stop promising on-time completion, surface the delay to the customer, and cancel the order with a full refund." }],
  },
  interactions: [
    {
      name: "Order",
      kind: "primary",
      outcome: "Order delivered, receipt shown.",
      steps: [
        S("Customer", "CustomerApp", "place order"),
        S("CustomerApp", "OrderService", "create order", false, "order placed"),
        S("OrderService", "OrderDB", "save order with deadline", false, "saved"),
        S("OrderService", "SellerGateway", "confirm order"),
        S("SellerGateway", "Seller", "confirm order", false, "accepted by seller"),
        S("OrderService", "OrderDB", "mark confirmed", false, "confirmed"),
        S("Seller", "SellerGateway", "delivered", true),
        S("SellerGateway", "OrderService", "report delivered", true),
        S("OrderService", "CustomerApp", "show delivered", true),
      ],
    },
  ],
});

describe("rendering fixes from the 6 Dec delivery run", () => {
  const code = () => sequenceFromSpec(normalizeFlows(delivery()).spec);

  it("lets a gateway pass its outside party's answer on", () => {
    expect(code()).toContain("Seller --> SellerGateway : accepted by seller\nSellerGateway --> OrderService : accepted by seller");
  });

  it("hides one-word status answers from data stores", () => {
    expect(code()).not.toContain("OrderDB --> OrderService : confirmed");
    expect(code()).not.toContain("OrderDB --> OrderService : saved");
  });

  it("ends the scenario with the person seeing the outcome", () => {
    expect(code().trim().split("\n").at(-2)).toBe("CustomerApp --> Customer : Order delivered, receipt shown");
  });

  it("shows the whole breach rule, wrapped instead of cut off", () => {
    const c = code();
    expect(c).toContain("full refund");
    expect(c).not.toContain("...");
  });
});

describe("a branch never fails a request that hasn't been made (6 Dec hotel and ONDC runs)", () => {
  it("hotel: 'release reservation' before 'reserve room' becomes a failed reservation", () => {
    const spec: DesignSpec = {
      title: "Hotel", summary: "", goals: [], assumptions: [], externalSystems: [], dataEntities: [], stateMachines: [], deployment: [],
      actors: [{ name: "Guest", description: "" }],
      components: [
        { name: "GuestBookingUI", kind: "ui", responsibility: "", provides: [], requires: [] },
        { name: "BookingService", kind: "service", responsibility: "", provides: [], requires: [] },
        { name: "RoomSearchService", kind: "service", responsibility: "", provides: [], requires: [] },
      ],
      dataStores: [{ name: "BookingDatabase", kind: "database", holds: [] }],
      interactions: [{
        name: "Book", kind: "primary", outcome: "booking confirmed",
        steps: [
          S("Guest", "GuestBookingUI", "book room"),
          S("GuestBookingUI", "BookingService", "create booking"),
          S("BookingService", "BookingDatabase", "reserve room", false, "room reserved"),
          S("BookingService", "BookingDatabase", "save booking"),
        ],
        alternatives: [{ afterStep: 2, mainCondition: "room is available", condition: "room already taken", outcome: "booking failed, room unavailable",
          steps: [S("BookingService", "BookingDatabase", "release reservation"), S("BookingService", "GuestBookingUI", "show unavailable")] }],
      }],
    };
    const { spec: out } = normalizeFlows(spec);
    expect(out.interactions[0].alternatives![0].afterStep).toBe(3);
    const code = sequenceFromSpec(out);
    expect(code).not.toContain("release reservation");
    expect(code.indexOf("BookingService -> BookingDatabase : reserve room")).toBeLessThan(code.indexOf("alt room already taken"));
  });

  it("ONDC-like: 'no courier available' moves after the request to the logistics provider", () => {
    const spec: DesignSpec = {
      title: "Delivery", summary: "", goals: [], assumptions: [], dataEntities: [], stateMachines: [], deployment: [],
      actors: [{ name: "Buyer", description: "" }],
      externalSystems: [{ name: "LogisticsProvider", description: "" }],
      components: [
        { name: "BuyerApp", kind: "ui", responsibility: "", provides: [], requires: [] },
        { name: "OrderService", kind: "service", responsibility: "", provides: [], requires: [] },
        { name: "DispatchService", kind: "service", responsibility: "", provides: [], requires: [] },
        { name: "NetworkGateway", kind: "gateway", responsibility: "", provides: [], requires: [] },
      ],
      dataStores: [{ name: "OrdersDB", kind: "database", holds: [] }],
      interactions: [{
        name: "Deliver", kind: "primary", outcome: "order delivered",
        steps: [
          S("Buyer", "BuyerApp", "place order"),
          S("BuyerApp", "OrderService", "create order"),
          S("OrderService", "DispatchService", "assign delivery"),
          S("DispatchService", "NetworkGateway", "find courier"),
          S("NetworkGateway", "LogisticsProvider", "request pickup", false, "pickup confirmed"),
          S("OrderService", "OrdersDB", "complete order"),
        ],
        alternatives: [{ afterStep: 3, mainCondition: "courier assigned", condition: "nobody available", outcome: "order cancelled, no courier",
          steps: [S("DispatchService", "NetworkGateway", "no courier available", true), S("OrderService", "OrdersDB", "cancel order")] }],
      }],
    };
    const { spec: out } = normalizeFlows(spec);
    expect(out.interactions[0].alternatives![0].afterStep).toBe(5);
    const code = sequenceFromSpec(out);
    expect(code).not.toContain("no courier available");
    expect(code).toContain("alt nobody available\nLogisticsProvider --> NetworkGateway : nobody available");
  });

  it("leaves alternative writes at the same point alone ('mark failed' vs 'mark confirmed')", () => {
    const { spec } = normalizeFlows(movie());
    const s2 = structuredClone(spec);
    s2.interactions[0].alternatives = [{ afterStep: 5, mainCondition: "ok", condition: "seats already taken", outcome: "failed",
      steps: [S("BookingService", "BookingDatabase", "mark failed")] }];
    expect(normalizeFlows(s2).spec.interactions[0].alternatives![0].afterStep).toBe(5);
  });
});
