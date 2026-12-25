import { vi, expect, it, afterEach } from "vitest";
import { captureServer, visitor } from "@/lib/analytics/server";
import { scrubUrl, safeProperties } from "@/lib/analytics/privacy";

const ph = vi.hoisted(() => ({ init: vi.fn(), capture: vi.fn() }));
vi.mock("posthog-js", () => ({ default: ph }));
const secret = {
  question: "PRIVATE",
  answer: "PRIVATE",
  email: "PRIVATE@host",
  source: "PRIVATE",
  url: "https://example.org/repo?PRIVATE",
  message: "PRIVATE",
  tags: 2,
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.resetModules();
});
it("filters both wrappers and the SDK metadata, even on deferred load", async () => {
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "test");
  vi.stubEnv("POSTHOG_KEY", "test");
  const send = vi.fn().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", send);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", { readyState: "loading" });
  const client = await import("@/lib/analytics/client");
  client.startAnalytics();
  client.track("repo_feedback_given", secret);
  captureServer("repo_feedback_given", "guest:test", secret);
  window.dispatchEvent(new Event("pointerdown"));
  await vi.waitFor(() => expect(ph.capture).toHaveBeenCalledTimes(1));
  expect(ph.capture.mock.calls[0]).toEqual([
    "repo_feedback_given",
    { tags: 2 },
  ]);
  expect(send.mock.calls[0][1].body).not.toContain("PRIVATE");
  const before = ph.init.mock.calls[0][1].before_send;
  const clean = before({
    properties: {
      $pathname: "/repos/embed/PRIVATE/PRIVATE",
      $current_url: "https://test/s/PRIVATE?PRIVATE",
      $referrer: "https://example.org?PRIVATE",
      utm_source: "PRIVATE",
      $session_entry_utm_source: "PRIVATE",
      $session_entry_gclid: "PRIVATE",
      title: "PRIVATE",
      ...secret,
    },
    $set_once: { $initial_current_url: "https://test/?PRIVATE" },
  });
  expect(JSON.stringify(clean)).not.toContain("PRIVATE");
  expect(clean.properties.$pathname).toBe("/repos/embed/[repository]");
});
it("only permits the four submission sources and hashed embed IDs", () => {
  for (const source of ["home", "repo_page", "gallery", "url_swap"])
    expect(safeProperties("repo_submitted", { source })).toEqual({ source });
  expect(safeProperties("repo_submitted", secret)).toEqual({});
  expect(safeProperties("embed_viewed", { owner_repo: "owner/name" })).toEqual(
    {},
  );
  expect(scrubUrl("/s/bearer?x=2#secret")).toBe("/s/[token]");
  expect(scrubUrl("/repos/embed/example/app?token=1")).toBe(
    "/repos/embed/[repository]",
  );
  expect(
    safeProperties("ask_question", {
      ...secret,
      result: "answered",
      files: 3,
      ms: 2,
      signed_in: true,
      length_bucket: "1-80",
    }),
  ).toEqual({
    result: "answered",
    files: 3,
    ms: 2,
    signed_in: true,
    length_bucket: "1-80",
  });
});
it("never accepts an account id from the guest analytics header", () => {
  const req = (value: string) =>
    new Request("http://localhost", {
      headers: { "x-schemata-visitor": value },
    });
  expect(visitor(req("user-123"), "api")).toBe("api");
  const value = "guest:" + crypto.randomUUID();
  expect(visitor(req(value), "api")).toBe(value);
});
