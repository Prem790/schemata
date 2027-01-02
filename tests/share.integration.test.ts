// Exports and share links against a real Postgres when TEST_DATABASE_URL is set (skipped otherwise).
// Who may read what: the owner, or anyone with a live link to exactly that version. Everyone else gets "not found".
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { CAB_SPEC } from "./fixtures/cabSpec";
import { componentFromSpec, sequenceFromSpec } from "@/lib/uml/fromSpec";

const url = process.env.TEST_DATABASE_URL;

// The signed-in user for each request (Better Auth is tested separately in auth.integration.test.ts).
let signedIn: string | null = null;
vi.mock("@/lib/session", async (actual) => ({ ...(await actual<typeof import("@/lib/session")>()), currentUserId: async () => signedIn }));
// The PlantUML server: a tiny PNG, and a gate that can hold renders open to test how many builds run at once.
let renderGate: Promise<void> | null = null;
let rendersStarted = 0;
vi.mock("@/lib/uml/render", () => ({
  renderPng: async () => {
    rendersStarted++;
    if (renderGate) await renderGate;
    return Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"));
  },
}));

describe.skipIf(!url)("exports and share links (integration)", () => {
  let pool: typeof import("@/lib/db/pool");
  let store: typeof import("@/lib/db/store");
  let shares: typeof import("@/lib/db/exports");
  let diagramRoute: typeof import("@/app/api/diagrams/[id]/export/route");
  let versionRoute: typeof import("@/app/api/versions/[id]/export/route");
  let shareRoute: typeof import("@/app/api/versions/[id]/share/route");
  let owner: string;
  let other: string;
  let chat: string;
  let v1: string;
  let v2: string;
  let comp1: string;
  let comp2: string;

  // Each test uses its own visitor IP, so the per-IP image limit of one test doesn't spill into another.
  const get = (
    route: { GET: (r: Request, c: { params: Promise<{ id: string }> }) => Promise<Response> },
    id: string,
    query: string,
    ip = "198.51.100.1",
  ) => route.GET(new Request(`http://localhost:3000/x?${query}`, { headers: { "x-real-ip": ip } }), { params: Promise.resolve({ id }) });
  const as = (user: string | null) => (signedIn = user);

  beforeAll(async () => {
    const shareUrl = new URL(url!);
    shareUrl.pathname += "_share";
    const admin = new Pool({ connectionString: url });
    await admin.query(`CREATE DATABASE "${shareUrl.pathname.slice(1)}"`).catch(() => {});
    await admin.end();
    const reset = new Pool({ connectionString: shareUrl.toString() });
    await reset.query(
      "DROP TABLE IF EXISTS daily_maps, audit_log, site_feedback, repo_feedback, spend_alerts, repo_answers, jobs, repo_analyses, repos, llm_calls, share_links, auth_verifications, auth_accounts, auth_sessions, generation_events, feedback, diagrams, versions, conversations, users, schema_migrations CASCADE",
    );
    await reset.end();
    process.env.DATABASE_URL = shareUrl.toString();
    pool = await import("@/lib/db/pool");
    store = await import("@/lib/db/store");
    shares = await import("@/lib/db/exports");
    diagramRoute = await import("@/app/api/diagrams/[id]/export/route");
    versionRoute = await import("@/app/api/versions/[id]/export/route");
    shareRoute = await import("@/app/api/versions/[id]/share/route");

    owner = (await store.upsertUser("owner@example.com", "Owner")).id;
    other = (await store.upsertUser("other@example.com", "Other")).id;
    chat = await store.createConversation(owner, "Cab Booking Platform");
    // Two versions of one design, each with a component and a sequence diagram.
    const save = async (prompt: string) => {
      const v = await store.createVersion(chat, prompt, ["component", "sequence"], "test");
      await store.saveSpec(v.id, { spec: CAB_SPEC, ms: 1, issues: [], fixed: false, autoAdded: [], lineNo: 1 });
      const ids: string[] = [];
      for (const [type, plantuml] of [["component", componentFromSpec(CAB_SPEC)], ["sequence", sequenceFromSpec(CAB_SPEC)]] as const) {
        const id = crypto.randomUUID();
        ids.push(id);
        await store.saveDiagram(v.id, {
          id, type, status: "ok", plantuml, svg: "<svg xmlns='http://www.w3.org/2000/svg'><text>x</text></svg>", error: null,
          required: [], missing: [], issues: [], repairs: 0, attempts: [], latencyMs: 1, tokensIn: 0, tokensOut: 0,
          mode: "new", sourceDiagramId: null, explanation: `The ${type} diagram.`,
        });
      }
      return { id: v.id, comp: ids[0] };
    };
    ({ id: v1, comp: comp1 } = await save("Build a cab-booking platform."));
    ({ id: v2, comp: comp2 } = await save("Add driver ratings."));
  });
  afterAll(async () => {
    await pool?.closeDb();
    delete process.env.DATABASE_URL;
  });

  it("lets the owner export, and nobody else (same 'not found' either way)", async () => {
    as(owner);
    expect((await get(diagramRoute, comp1, "format=puml")).status).toBe(200);
    expect((await get(versionRoute, v1, "format=md")).status).toBe(200);
    as(other);
    expect((await get(diagramRoute, comp1, "format=puml")).status).toBe(404);
    expect((await get(versionRoute, v1, "format=md")).status).toBe(404);
    as(null);
    expect((await get(diagramRoute, comp1, "format=svg")).status).toBe(404);
  });

  it("serves every format with a download name, and SVG locked down against scripts", async () => {
    as(owner);
    for (const [format, type] of [["png", "image/png"], ["svg", "image/svg+xml"], ["mmd", "text/plain"], ["drawio", "application/vnd.jgraph.mxfile"]]) {
      const res = await get(diagramRoute, comp1, `format=${format}`);
      expect(res.status, format).toBe(200);
      expect(res.headers.get("content-type")).toContain(type);
      expect(res.headers.get("content-disposition")).toBe(`attachment; filename="cab-booking-platform-component.${format}"`);
    }
    const svg = await get(diagramRoute, comp1, "format=svg&inline=1");
    expect(svg.headers.get("content-disposition")).toMatch(/^inline/);
    expect(svg.headers.get("content-security-policy")).toContain("sandbox");
    expect((await get(diagramRoute, comp1, "format=exe")).status).toBe(400);
    for (const format of ["pdf", "md", "zip", "buildkit"]) expect((await get(versionRoute, v1, `format=${format}`)).status, format).toBe(200);
    expect(await (await get(versionRoute, v1, "format=md")).text()).toContain("> Build a cab-booking platform.");
  });

  it("creates one link per version, only for its owner", async () => {
    as(other);
    expect((await shareRoute.POST(new Request("http://x"), { params: Promise.resolve({ id: v1 }) })).status).toBe(404);
    as(null);
    expect((await shareRoute.POST(new Request("http://x"), { params: Promise.resolve({ id: v1 }) })).status).toBe(401);
    as(owner);
    const first = await (await shareRoute.POST(new Request("http://x"), { params: Promise.resolve({ id: v1 }) })).json();
    const again = await (await shareRoute.POST(new Request("http://x"), { params: Promise.resolve({ id: v1 }) })).json();
    expect(first.link.url).toMatch(/^http:\/\/localhost:3000\/s\/[A-Za-z0-9_-]{32}$/);
    expect(again.link.url).toBe(first.link.url);
    expect((await (await shareRoute.GET(new Request("http://x"), { params: Promise.resolve({ id: v1 }) })).json()).link.url).toBe(first.link.url);
  });

  it("opens exactly the shared version to anyone with the link, and nothing else", async () => {
    as(owner);
    const token = (await shares.createShareLink(owner, v1))!.token;
    as(null);
    expect(await shares.versionForShareToken(token)).toBe(v1);
    expect((await get(diagramRoute, comp1, `format=svg&share=${token}`)).status).toBe(200);
    expect((await get(versionRoute, v1, `format=buildkit&share=${token}`)).status).toBe(200);
    expect((await get(versionRoute, v2, `format=buildkit&share=${token}`)).status).toBe(404);
    expect((await get(versionRoute, v1, `format=pdf&share=${token}`)).status).toBe(200);
    // The same link doesn't open the other version of the chat.
    expect((await get(diagramRoute, comp2, `format=svg&share=${token}`)).status).toBe(404);
    expect((await get(versionRoute, v2, `format=md&share=${token}`)).status).toBe(404);
    // Made-up or malformed tokens open nothing.
    expect((await get(diagramRoute, comp1, `format=svg&share=${"A".repeat(32)}`)).status).toBe(404);
    expect(await shares.versionForShareToken("'; DROP TABLE share_links; --")).toBeNull();
  });

  it("stops working the moment the link is turned off, and a new link is a new token", async () => {
    as(owner);
    const old = (await shares.createShareLink(owner, v1))!.token;
    await shareRoute.DELETE(new Request("http://x"), { params: Promise.resolve({ id: v1 }) });
    as(null);
    expect(await shares.versionForShareToken(old)).toBeNull();
    expect((await get(diagramRoute, comp1, `format=svg&share=${old}`)).status).toBe(404);
    as(owner);
    expect((await (await shareRoute.GET(new Request("http://x"), { params: Promise.resolve({ id: v1 }) })).json()).link).toBeNull();
    const fresh = (await shares.createShareLink(owner, v1))!.token;
    expect(fresh).not.toBe(old);
    expect(await shares.versionForShareToken(fresh)).toBe(v1);
  });

  it("caches publicly only what was opened through a share link, never the owner's own downloads", async () => {
    const token = (await shares.createShareLink(owner, v1))!.token;
    as(owner);
    // Signed in as the owner with a made-up token: allowed as the owner, so the response stays private.
    const ownerWithFakeToken = await get(diagramRoute, comp1, `format=svg&share=${"B".repeat(32)}`, "198.51.100.30");
    expect(ownerWithFakeToken.status).toBe(200);
    expect(ownerWithFakeToken.headers.get("cache-control")).toMatch(/^private/);
    expect(ownerWithFakeToken.headers.get("x-robots-tag")).toBeNull();
    expect((await get(versionRoute, v1, "format=md", "198.51.100.30")).headers.get("cache-control")).toMatch(/^private/);
    as(null);
    const viaLink = await get(diagramRoute, comp1, `format=svg&share=${token}`, "198.51.100.30");
    expect(viaLink.headers.get("cache-control")).toMatch(/^public/);
    expect(viaLink.headers.get("x-robots-tag")).toBe("noindex");
  });

  it("limits image exports to 20 a minute per IP (429 with Retry-After); text formats stay unlimited", async () => {
    as(owner);
    const ip = "198.51.100.40";
    for (let i = 0; i < 20; i++) expect((await get(diagramRoute, comp1, "format=png", ip)).status).toBe(200);
    const over = await get(diagramRoute, comp1, "format=png", ip);
    expect(over.status).toBe(429);
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
    // PDF and ZIP count against the same allowance; SVG, PlantUML, Mermaid, draw.io and Markdown don't.
    expect((await get(versionRoute, v1, "format=pdf", ip)).status).toBe(429);
    expect((await get(versionRoute, v1, "format=buildkit", ip)).status).toBe(200);
    for (const f of ["svg", "puml", "mmd", "drawio"]) expect((await get(diagramRoute, comp1, `format=${f}`, ip)).status, f).toBe(200);
    expect((await get(versionRoute, v1, "format=md", ip)).status).toBe(200);
    // Another visitor is unaffected.
    expect((await get(diagramRoute, comp1, "format=png", "198.51.100.41")).status).toBe(200);
  });

  it("builds at most 2 PDFs or ZIPs at once; a third gets 503 busy while they run", async () => {
    as(owner);
    let release!: () => void;
    renderGate = new Promise<void>((r) => (release = r));
    rendersStarted = 0;
    const first = get(versionRoute, v1, "format=pdf", "198.51.100.50");
    const second = get(versionRoute, v1, "format=zip", "198.51.100.51");
    // Wait until both builds are rendering (2 diagrams each).
    for (let i = 0; i < 200 && rendersStarted < 4; i++) await new Promise((r) => setTimeout(r, 10));
    expect(rendersStarted).toBe(4);
    const third = await get(versionRoute, v1, "format=pdf", "198.51.100.52");
    expect(third.status).toBe(503);
    expect((await third.json()).error.code).toBe("busy");
    expect((await get(versionRoute, v1, "format=md", "198.51.100.52")).status).toBe(200); // not a build
    release();
    renderGate = null;
    expect([(await first).status, (await second).status]).toEqual([200, 200]);
    expect((await get(versionRoute, v1, "format=pdf", "198.51.100.52")).status).toBe(200);
  });

  it("closes every link and export when the chat is deleted", async () => {
    const token = (await shares.createShareLink(owner, v1))!.token;
    await store.deleteConversation(owner, chat);
    expect(await shares.versionForShareToken(token)).toBeNull();
    as(owner);
    expect((await get(versionRoute, v1, "format=md")).status).toBe(404);
    expect(await shares.createShareLink(owner, v1)).toBeNull();
  });
});
