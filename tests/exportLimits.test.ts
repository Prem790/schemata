import { describe, expect, it } from "vitest";
import { MAX_BUILDS, RENDERS_PER_MINUTE, takeRender, withBuildSlot } from "@/lib/export/limits";

describe("image export limits", () => {
  it("allows 20 renders a minute per IP, then says how long to wait", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < RENDERS_PER_MINUTE; i++) expect(takeRender("192.0.2.1", t0 + i * 1000).ok).toBe(true);
    const over = takeRender("192.0.2.1", t0 + 30_000);
    expect(over).toEqual({ ok: false, retryAfterSec: 30 });
    // Another visitor has their own allowance, and the first one's frees up as the minute passes.
    expect(takeRender("192.0.2.2", t0 + 30_000).ok).toBe(true);
    expect(takeRender("192.0.2.1", t0 + 60_000).ok).toBe(true);
  });

  it("runs at most 2 PDF/ZIP builds at once and refuses the rest until one finishes", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const running = Array.from({ length: MAX_BUILDS }, () => withBuildSlot(() => gate.then(() => "built")));
    expect(await withBuildSlot(async () => "extra")).toBeNull();
    release();
    expect(await Promise.all(running)).toEqual(["built", "built"]);
    expect(await withBuildSlot(async () => "after")).toBe("after");
  });
});
