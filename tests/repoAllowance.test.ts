import { describe, expect, it } from "vitest";
import { allowanceText } from "@/components/repo/RepoActions";

const limits = { user: 5, guest: 1 };

describe("repository allowance text", () => {
  it("is free for admins", () => {
    expect(allowanceText(true, false, null, limits)).toBe("Free for admins.");
  });

  it("tells guests both limits, from the settings", () => {
    expect(allowanceText(false, true, null, limits)).toBe("Free: 1 repository a day without an account, 5 a day when signed in.");
    expect(allowanceText(false, true, null, { user: 10, guest: 2 })).toBe("Free: 2 repositories a day without an account, 10 a day when signed in.");
  });

  it("counts down for a signed-in user", () => {
    expect(allowanceText(false, false, { limit: 5, remaining: 5 }, limits)).toBe("Uses 1 analysis · 5 of 5 left today.");
    expect(allowanceText(false, false, { limit: 5, remaining: 3 }, limits)).toBe("Uses 1 analysis · 3 of 5 left today.");
    expect(allowanceText(false, false, { limit: 5, remaining: 0 }, limits)).toBe("You've used all 5 repository analyses for today.");
  });

  it("falls back to the plain limit when the count is unknown, and says nothing without a limit", () => {
    expect(allowanceText(false, false, null, limits)).toBe("Uses 1 of your 5 daily repository analyses.");
    expect(allowanceText(false, false, null, { user: 0, guest: 1 })).toBe("");
  });
});
