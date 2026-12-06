import type { DesignSpec } from "@/lib/schemas";

const S = (from: string, to: string, message: string, async = false, reply = "") => ({ from, to, message, async, reply });

/** A cab-booking design as the model returned it in a real run: one flow delivers all four goals. */
export const CAB_SPEC: DesignSpec = {
  title: "Cab Booking Platform",
  summary: "Customers request rides, drivers accept them, customers track the ride until completion.",
  goals: [
    { id: "G1", description: "Allow a customer to request a ride.", coveredBy: ["CustomerApp", "RideService", "RideDatabase"] },
    { id: "G2", description: "Allow a driver to accept an assigned ride.", coveredBy: ["DriverApp", "MatchingService", "RideService"] },
    { id: "G3", description: "Allow a customer to track the ride until completion.", coveredBy: ["CustomerApp", "TrackingService", "RideService", "RideDatabase"] },
    { id: "G4", description: "Complete the ride lifecycle successfully.", coveredBy: ["RideService", "RideDatabase"] },
  ],
  actors: [
    { name: "Customer", description: "Requests and tracks rides" },
    { name: "Driver", description: "Accepts and drives rides" },
  ],
  externalSystems: [],
  components: [
    { name: "CustomerApp", kind: "ui", responsibility: "Customer app", provides: [], requires: [] },
    { name: "DriverApp", kind: "ui", responsibility: "Driver app", provides: [], requires: [] },
    { name: "RideService", kind: "service", responsibility: "Owns the ride lifecycle", provides: ["RideAPI"], requires: [] },
    { name: "MatchingService", kind: "service", responsibility: "Finds and offers drivers", provides: ["MatchingAPI"], requires: [] },
    { name: "TrackingService", kind: "service", responsibility: "Ride status", provides: ["TrackingAPI"], requires: [] },
  ],
  dataStores: [{ name: "RideDatabase", kind: "database", holds: ["Ride", "Driver", "RideLocationUpdate"] }],
  dataEntities: [
    { name: "Ride", attributes: ["rideId:string", "status:string"], relations: [{ target: "Driver", kind: "references", label: "assigned driver" }, { target: "RideLocationUpdate", kind: "has-many", label: "location updates" }] },
    { name: "Driver", attributes: ["driverId:string"], relations: [] },
    { name: "RideLocationUpdate", attributes: ["location:string"], relations: [{ target: "Ride", kind: "belongs-to", label: "belongs to ride" }] },
  ],
  interactions: [
    {
      name: "RequestAndCompleteRide",
      kind: "primary",
      trigger: "customer requests a ride",
      outcome: "The ride is accepted, tracked, and completed.",
      satisfies: ["G1", "G2", "G3", "G4"],
      steps: [
        S("Customer", "CustomerApp", "request ride", false, "ride status"),
        S("CustomerApp", "RideService", "create ride", false, "rideId"),
        S("RideService", "RideDatabase", "store ride"),
        S("RideService", "MatchingService", "assign driver", false, "assigned"),
        S("MatchingService", "DriverApp", "offer ride", true),
        S("Driver", "DriverApp", "accept ride"),
        S("DriverApp", "RideService", "confirm acceptance"),
        S("RideService", "RideDatabase", "update ride"),
        S("Driver", "DriverApp", "complete ride"),
        S("DriverApp", "RideService", "record completion"),
        S("RideService", "RideDatabase", "mark completed"),
      ],
      alternatives: [
        { afterStep: 4, mainCondition: "driver found", condition: "no driver available", steps: [S("RideService", "RideDatabase", "cancel ride")], outcome: "The customer is told no driver is available." },
      ],
    },
  ],
  stateMachines: [
    {
      entity: "Ride",
      states: ["requested", "assigned", "accepted", "inProgress", "completed", "cancelled"],
      transitions: [
        { from: "requested", to: "assigned", event: "driverAssigned" },
        { from: "assigned", to: "accepted", event: "driverAccepted" },
        { from: "assigned", to: "cancelled", event: "driverRejectedOrUnavailable" },
        { from: "accepted", to: "inProgress", event: "tripStarted" },
        { from: "inProgress", to: "completed", event: "tripCompleted" },
      ],
    },
  ],
  deployment: [],
  assumptions: [],
};
