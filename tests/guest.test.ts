// Guest mode building blocks: the signed guest cookie, the signed chat token, design lines from a guest chat,
// and the Cloudflare Turnstile check (with Cloudflare stubbed).
import { afterEach, describe, expect, it, vi } from "vitest";
import { GUEST_COOKIE, guestCookieHeader, guestIdentity, readGuestId } from "@/lib/guest/cookie";
import { type GuestState, type GuestVersion, createGuestCollector, decodeGuestState, encodeGuestState, guestDesignLines } from "@/lib/guest/state";
import { verifyTurnstile } from "@/lib/guest/turnstile";
import { MOCK_SPEC } from "@/lib/llm/mock";

const withCookie = (value: string) => new Request("http://localhost/", { headers: { cookie: `other=1; ${value}` } });
const cookiePart = (header: string) => header.split(";")[0];

/** A request as it arrives from this address. */
const from = (ip: string) => new Request("http://site.test/", { headers: ip === "unknown" ? {} : { "x-real-ip": ip } });

describe("guest cookie", () => {
  it("issues a signed id and reads it back", () => {
    const fresh = guestIdentity(new Request("http://localhost/"));
    expect(fresh.isNew).toBe(true);
    const header = guestCookieHeader(fresh.id);
    expect(header).toMatch(new RegExp(`^${GUEST_COOKIE.replace(".", "\\.")}=`));
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    const again = guestIdentity(withCookie(cookiePart(header)));
    expect(again).toEqual({ id: fresh.id, isNew: false });
  });

  it("ignores a forged or damaged cookie", () => {
    const header = guestCookieHeader("11111111-1111-4111-8111-111111111111");
    const [name, value] = cookiePart(header).split("=");
    const [, signature] = value.split(".");
    expect(readGuestId(withCookie(`${name}=22222222-2222-4222-8222-222222222222.${signature}`))).toBeNull();
    expect(readGuestId(withCookie(`${name}=11111111-1111-4111-8111-111111111111.bad`))).toBeNull();
    expect(readGuestId(withCookie(`${name}=not-a-uuid`))).toBeNull();
  });
});

function version(no: number, lineNo: number | null, extra: Partial<GuestVersion> = {}): GuestVersion {
  return {
    id: `v${no}`,
    versionNo: no,
    prompt: `prompt ${no}`,
    types: ["component"],
    effectivePrompt: `history ${no}`,
    status: "completed",
    spec:
      lineNo === null
        ? null
        : {
            spec: MOCK_SPEC, ms: 1, issues: [], fixed: false, autoAdded: [], designStatus: "checked", changes: [], plan: [],
            relation: no === 1 ? "new" : "update", lineNo, parentVersionNo: null, parentVersionId: null, effectivePrompt: `history ${no}`,
          },
    answer: null,
    diagrams: [],
    error: null,
    model: null,
    timings: null,
    totalMs: null,
    ...extra,
  };
}

describe("guest chat token", () => {
  const guestId = "33333333-3333-4333-8333-333333333333";
  const state: GuestState = { v: 1, guestId, issuedAt: Date.now(), versions: [version(1, 1)] };

  it("round-trips for the same browser", () => {
    expect(decodeGuestState(encodeGuestState(state), guestId)).toEqual(state);
  });

  it("rejects an edited token, another browser's token, an old token and an oversized one", () => {
    const token = encodeGuestState(state);
    expect(decodeGuestState(token.replace("prompt 1", "prompt X"), guestId)).toBeNull();
    expect(decodeGuestState(token, "44444444-4444-4444-8444-444444444444")).toBeNull();
    expect(decodeGuestState(token, guestId, Date.now() + 8 * 24 * 60 * 60 * 1000)).toBeNull();
    expect(decodeGuestState("x".repeat(3_000_001), guestId)).toBeNull();
    expect(decodeGuestState("no-dot-here", guestId)).toBeNull();
  });

  it("takes the latest designed version of each line, skipping answers and failed messages", () => {
    const lines = guestDesignLines({
      ...state,
      versions: [version(1, 1), version(2, 1), version(3, 2), version(4, null, { status: "failed" }), version(5, 1, { answer: "text" })],
    });
    expect(lines.map((l) => [l.lineNo, l.versionNo, l.effectivePrompt])).toEqual([
      [1, 2, "history 2"],
      [2, 3, "history 3"],
    ]);
  });

  it("collects a version from the generation events, without the model's raw attempts", () => {
    const c = createGuestCollector({ id: "v9", versionNo: 9, prompt: "p", types: ["component"], effectivePrompt: "p" });
    c.record({ event: "spec", data: version(1, 1).spec! });
    c.record({
      event: "diagram_completed",
      data: {
        id: "d1", type: "component", status: "ok", plantuml: "@startuml\n@enduml", svg: "<svg/>", error: null, required: [], missing: [],
        issues: [], repairs: 0, attempts: [{ code: "x", error: null, stage: "render" }], latencyMs: 1, tokensIn: 0, tokensOut: 0,
        mode: "new", sourceDiagramId: null, explanation: null,
      },
    });
    c.record({ event: "done", data: { status: "completed", timings: { total: 5 }, totalMs: 5 } });
    const v = c.version();
    expect(v.status).toBe("completed");
    expect(v.effectivePrompt).toBe("history 1");
    expect(v.diagrams).toHaveLength(1);
    expect("attempts" in v.diagrams[0]).toBe(false);
  });
});

describe("Turnstile check", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const cloudflare = (answer: () => Promise<Response>) => {
    const fetch = vi.fn((_input: unknown, _init?: RequestInit) => answer());
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };

  it("asks Cloudflare and passes only on success", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "1x0000000000000000000000000000000AA");
    const fetch = cloudflare(async () => Response.json({ success: true }));
    expect(await verifyTurnstile("token", from("203.0.113.5"))).toEqual({ ok: true });
    const body = fetch.mock.calls[0][1]!.body as URLSearchParams;
    expect(body.get("response")).toBe("token");
    expect(body.get("remoteip")).toBe("203.0.113.5");

    cloudflare(async () => Response.json({ success: false, "error-codes": ["invalid-input-response"] }));
    expect(await verifyTurnstile("token", from("203.0.113.5"))).toMatchObject({ ok: false, code: "bot_check_failed" });
  });

  it("fails without a token, and fails closed when Cloudflare can't be reached", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "1x0000000000000000000000000000000AA");
    const fetch = cloudflare(async () => {
      throw new Error("network down");
    });
    expect(await verifyTurnstile(undefined, from("203.0.113.5"))).toMatchObject({ ok: false, code: "bot_check_failed" });
    expect(fetch).not.toHaveBeenCalled();
    expect(await verifyTurnstile("token", from("203.0.113.5"))).toMatchObject({ ok: false, code: "bot_check_unavailable" });
  });

  it("is skipped in development without keys, and refuses guests in production without keys", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    expect(await verifyTurnstile(undefined, from("203.0.113.5"))).toEqual({ ok: true });
    vi.stubEnv("NODE_ENV", "production");
    expect(await verifyTurnstile("token", from("203.0.113.5"))).toMatchObject({ ok: false, code: "bot_check_not_configured" });
  });
});
