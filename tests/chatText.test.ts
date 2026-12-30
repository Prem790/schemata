import { describe, expect, it } from "vitest";
import { groupByDate } from "@/lib/dateGroups";
import { isRepoLink, limitText } from "@/lib/inputMode";
import { MOCK_REQUIREMENTS, MOCK_SPEC } from "@/lib/llm/mock";
import { assumptionsOf, changeText, openIssues } from "@/lib/replyText";
import { countText, listNames } from "@/lib/words";

describe("the sidebar's date headings", () => {
  const now = new Date(2026, 2, 15, 9, 30); // 15 March 2026, 09:30 here
  const at = (y: number, m: number, d: number, h = 12) => ({ updatedAt: new Date(y, m - 1, d, h) });
  const headings = (...items: { updatedAt: Date }[]) => groupByDate(items, now).map((g) => [g.name, g.items.length]);
  it("goes from days to weeks to months", () => {
    expect(headings(at(2026, 3, 15, 0), at(2026, 3, 14, 23), at(2026, 3, 13), at(2026, 3, 8), at(2026, 3, 7), at(2026, 2, 13), at(2026, 2, 12), at(2026, 1, 30), at(2026, 1, 2), at(2025, 12, 31))).toEqual([
      ["Today", 1],
      ["Yesterday", 1],
      ["Previous 7 days", 2],
      ["Previous 30 days", 2],
      ["February", 1],
      ["January", 2],
      ["December 2025", 1],
    ]);
  });
  it("reads dates sent as text, and puts a clock that runs ahead under Today", () => {
    expect(groupByDate([{ updatedAt: new Date(2026, 2, 16).toISOString() }], now)[0].name).toBe("Today");
    expect(groupByDate([], now)).toEqual([]);
  });
});

describe("the input bar's mode", () => {
  it("takes a GitHub address on its own for a repository", () => {
    for (const t of ["https://github.com/psf/requests", " github.com/psf/requests \n", "https://www.github.com/psf/requests/tree/main/src", "git@github.com:psf/requests.git"])
      expect(isRepoLink(t), t).toBe(true);
  });
  it("leaves everything else alone", () => {
    for (const t of ["Design something like https://github.com/psf/requests", "https://github.com/psf/requests but smaller", "input/output", "https://github.com/psf", "https://example.com/a/b", ""])
      expect(isRepoLink(t), t).toBe(false);
  });
  it("shows no number before the session is known", () => {
    expect([limitText(null), limitText(4), limitText(6)]).toEqual(["Choose the diagrams to draw", "Choose up to 4", "Choose up to 6"]);
  });
});

describe("a reply's words", () => {
  it("says what changed", () => {
    expect(changeText(["+ component NotificationService", "+ flow Cancel a ride", "~ component RideService", "− data store Cache", "+ goal Tell the rider", "~ deployment node App"])).toBe(
      "Added NotificationService and the “Cancel a ride” flow. Changed RideService. Removed Cache.",
    );
    expect(changeText(["+ goal Add email alerts."])).toBe("Added the goal “Add email alerts”.");
    expect(changeText([])).toBe("");
  });
  it("drops the review's labels from open issues", () => {
    expect(openIssues(["Review (high): No refund path.", "Review (high): No refund path.", 'Goal G1 is not covered by any element.'])).toEqual(["No refund path.", "Goal G1 is not covered by any element."]);
  });
  it("lists every assumption, the ones that matter most first", () => {
    const requirements = {
      ...MOCK_REQUIREMENTS,
      assumptions: [
        { statement: "Refunds are manual", reason: "", impact: "low" as const },
        { statement: "Riders pay by card.", reason: "", impact: "high" as const },
      ],
    };
    expect(assumptionsOf({ ...MOCK_SPEC, requirements })).toEqual([
      "Riders pay by card.",
      "How are new circulars found? Hourly scheduled pull.",
      "Refunds are manual.",
      "Existing controls are kept in a control register database.",
    ]);
  });
  it("groups counts in thousands", () => {
    expect([7, 1234, 105_578, 2_000_000].map(countText)).toEqual(["7", "1,234", "105,578", "2,000,000"]);
  });
  it("joins names", () => {
    expect([[], ["A"], ["A", "B"], ["A", "B", "C"], ["A", "B", "C", "D", "E"]].map((x) => listNames(x))).toEqual(["", "A", "A and B", "A, B and C", "A, B, C and 2 more"]);
  });
});
