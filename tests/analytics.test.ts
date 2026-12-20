import { afterEach, describe, expect, it, vi } from "vitest";
import { scrubUrl } from "@/lib/analytics/client";
import { captureServer } from "@/lib/analytics/server";

describe("analytics", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.POSTHOG_KEY;
    delete process.env.POSTHOG_HOST;
  });

  it("keeps share-link tokens out of page addresses", () => {
    expect(scrubUrl("https://schemata.co.in/s/abc123XYZ?x=1")).toBe("https://schemata.co.in/s/[token]?x=1");
    expect(scrubUrl("https://schemata.co.in/chat?c=1")).toBe("https://schemata.co.in/chat?c=1");
  });

  it("sends nothing from the server without a PostHog key", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    captureServer("design_generated", "user-1");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends server events with an id, never creating profiles for guests", async () => {
    process.env.POSTHOG_KEY = "phc_test";
    process.env.POSTHOG_HOST = "https://eu.i.posthog.com/";
    const fetch = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    captureServer("design_generated", "guest:abc", { status: "completed" });
    captureServer("user_signed_up", "user-1", { method: "google" });
    expect(fetch.mock.calls[0][0]).toBe("https://eu.i.posthog.com/i/v0/e/");
    const guest = JSON.parse(fetch.mock.calls[0][1].body);
    expect(guest).toMatchObject({ api_key: "phc_test", event: "design_generated", distinct_id: "guest:abc" });
    expect(guest.properties).toMatchObject({ status: "completed", $process_person_profile: false });
    const user = JSON.parse(fetch.mock.calls[1][1].body);
    expect(user.properties.$process_person_profile).toBeUndefined();
  });

  it("never throws when PostHog can't be reached", async () => {
    process.env.POSTHOG_KEY = "phc_test";
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(() => captureServer("x", "user-1")).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
