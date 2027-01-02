/**
 * The design shown on the homepage: a real one, kept in tests/fixtures/cabSpec.ts. The two drawings in public/showcase
 * are PlantUML's own output for it, and tests/showcase.test.ts checks the files below against a fresh export.
 */
export const DESIGN = {
  prompt: "Build a cab booking platform with a customer app, a driver app and ride tracking.",
  title: "Cab Booking Platform",
  component: { src: "/showcase/cab-component.svg", width: 356, height: 569 },
  sequence: { src: "/showcase/cab-sequence.svg", width: 819, height: 699 },
};

export const KIT = {
  folder: "cab-booking-platform-build-kit",
  files: [
    "AGENTS.md",
    "docs/design.md",
    "docs/diagrams/component.mmd",
    "docs/diagrams/component.puml",
    "docs/diagrams/sequence.mmd",
    "docs/diagrams/sequence.puml",
    "milestones/01-foundation.md",
    "milestones/02-core-components.md",
    "milestones/03-integrations.md",
    "milestones/04-end-to-end-flows.md",
    "milestones/05-safeguards-and-deployment.md",
    "milestones/06-release-checks.md",
    "structure.txt",
  ],
  open: "milestones/02-core-components.md",
  /** Parts of that file, as exported. */
  excerpt: [
    "# 02 · Core components",
    "## Goal\n\nImplement providers before consumers and test their public interfaces.",
    "## Components touched\n\n- MatchingService (service) — Finds and offers drivers. Provides MatchingAPI.\n- RideService (service) — Owns the ride lifecycle. Provides RideAPI.",
    "## Likely files and folders\n\n- tests/core/\n- services/matching-service/\n- services/ride-service/",
    "## Done when\n\n- Each required interface has a tested provider or an explicit external boundary.\n- All tests pass, including the tests for this milestone.",
  ],
};
