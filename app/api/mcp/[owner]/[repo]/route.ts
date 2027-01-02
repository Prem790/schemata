import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getRepo, servedAnalysis } from "@/lib/db/repos";
import { rawFile } from "@/lib/github/repo";
import { orUnavailable } from "@/lib/http/unavailable";
import { createRateLimit } from "@/lib/mcp/rateLimit";
import { repoServer } from "@/lib/mcp/repoServer";
import { parseRepoName } from "@/lib/repo/names";
import { clientNetwork } from "@/lib/session";

const take = createRateLimit();
const fail = (status: number, message: string, headers?: HeadersInit) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }, { status, headers });

/** The MCP server of one analysed repository. Stateless: each POST gets its own server and transport. */
export const POST = orUnavailable(serve, (message) => fail(503, message));

async function serve(req: Request, { params }: { params: Promise<{ owner: string; repo: string }> }) {
  const allowed = take(clientNetwork(req));
  if (!allowed.ok) return fail(429, "Too many requests, retry later.", { "Retry-After": String(allowed.retryAfter) });
  const { owner, repo: slug } = await params;
  const names = parseRepoName(owner, slug);
  const repo = names && (await getRepo(names.owner, names.name));
  const analysis = repo && (await servedAnalysis(repo.id, repo.latestSha));
  if (!repo || !analysis) return fail(404, "Schemata has no diagram of this repository yet.");
  const server = repoServer({
    owner: repo.owner,
    name: repo.name,
    analysis,
    readFile: (path, max) => rawFile(repo.owner, repo.name, analysis.sha, path, max),
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, maxRequestBodySize: 16_384 });
  await server.connect(transport);
  return transport.handleRequest(req);
}

const notAllowed = () => fail(405, "Method not allowed", { Allow: "POST" });
export const GET = notAllowed;
export const DELETE = notAllowed;
