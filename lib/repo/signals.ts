import type { RepoSource } from "./source";

/**
 * Code signals (engine v5): lines that show what a file DOES, found by code before the model reads anything. A signal
 * is a declaration or an operation ("app.use(", "class CookieJar", "requests.post("), never a dependency name alone.
 * Roles tell the model which files hold real capabilities (so they get their own boxes); remote calls are the only
 * proof an outside service is really called (so the diagram never shows a service just because it's installed).
 */

export type Signal = { file: string; line: number; role: string; call: string; remote: boolean };

/** Documentation and tutorial sources: code, but never part of the running project. */
export const isDocumentationSource = (p: string) =>
  /(?:^|\/)(?:doctests?|docs?[_-]src|tutorials?|_?examples?(?:[_-]src)?|mocks?|mock[_-][\w-]+|fakes?)(?:\/|$)/i.test(p);

const ROLES: [string, RegExp][] = [
  ["ASGI", /\basync\s+def\s+__call__\s*\(\s*self,\s*scope\b|\bawait\s+super\(\)\.__call__\(\s*scope,\s*receive,\s*send/],
  ["WSGI", /\bdef\s+(?:wsgi_app|__call__)\s*\(\s*self,\s*environ\b|\breturn\s+self\.wsgi_app\(\s*environ,\s*start_response/],
  ["HTTP transport", /\b(?:conn|connection)\.urlopen\s*\(/],
  ["Request dispatch", /\b(?:this|self|app)\.(?:router\.handle|dispatch_request|full_dispatch_request|handleRequest)\s*\(/],
  ["Protocol server", /\b(?:FastMCP|McpServer|MCPServer|Server\.stdio)\s*\(/],
  ["HTTP server", /\b(?:https?|http2)\.create(?:Secure)?Server\s*\(|\bhttp\.ListenAndServe\s*\(|\buvicorn\.run\s*\(|\bapp\.listen\s*\(|\bnew\s+Hono\s*\(|\bgin\.(?:Default|New)\s*\(|\becho\.New\s*\(/],
  ["HTTP API", /^\s*(?:export\s+)?(?:const\s+|let\s+|var\s+)?\w+\s*(?::\s*\w+\s*)?=\s*(?:FastAPI|Flask|express|Koa|new\s+Koa)\s*\(/],
  [
    "Routing",
    /\bclass\s+\w*(?:Router|Route)\b|\bdef\s+(?:get_request_handler|add_api_route)\b|\bnew\s+Router\s*\(|\bexpress\.Router\s*\(|\bBlueprint\s*\(|\b(?:app|router)\.(?:route|add_route|add_api_route)\s*\(|^@(?:app|router|bp|blueprint)\.(?:get|post|put|patch|delete|route)\s*\(|\b(?:mux|http)\.HandleFunc\s*\(|^type\s+\w*(?:Router|Mux)\s+(?:struct|interface)\b/,
  ],
  [
    "Middleware",
    /\b(?:app|router|this|self|proto)\.(?:use|add_middleware)\s*(?:=|\()|\bclass\s+\w*Middleware\b|^use\s*\(\s*(?:fn|middleware|handler)\s*\)\s*\{|^func\s+\(\w+\s+\*?\w+\)\s+Use\s*\(/,
  ],
  ["Command line", /\bargparse\.ArgumentParser\s*\(|^@(?:click|app)\.(?:command|group)\b|\btyper\.Typer\s*\(|\bprogram\.command\s*\(|\byargs\s*\(|&cobra\.Command\s*\{/],
  ["Authentication", /\bclass\s+\w*(?:Auth|Authenticator|Authentication)\b/],
  ["Session management", /\bclass\s+\w*Session(?:Interface|Mixin|Store)?\b|\bdef\s+(?:open_session|save_session)\s*\(/],
  ["Delegation", /\bdelegat(?:e|es)\s*\(\s*(?:proto|this|exports)\b/],
  ["Application factory", /\b(?:function|def)\s+(?:createApplication|create_app|createServer)\s*\(/],
  ["Public interface", /^(?:module\.exports\s*=\s*require\(|__all__\s*=|from\s+\.\w+\s+import\s+)/],
  ["Cookie handling", /\bclass\s+\w*CookieJar\b|\bdef\s+(?:extract|merge)_cookies/],
  ["Dependency resolution", /\b(?:async\s+)?def\s+(?:solve_dependencies|get_dependant)\b/],
  ["Schema generation", /\bdef\s+(?:get_openapi|generate_schema)\b/],
  ["Request preparation", /\bclass\s+\w*(?:PreparedRequest|RequestBuilder)\b/],
  ["View rendering", /\bfunction\s+View\s*\(|\bclass\s+\w*View(?:Engine)?\b|\brender_template\s*\(/],
  ["Events", /\bclass\s+\w*(?:EventHandler|EventBus|EventEmitter)\b|\bdef\s+dispatch_hook\b/],
];

const REMOTE: [string, RegExp][] = [
  // A bare fetch() or urlopen(), never a method of the same name (hono's app.fetch); session only for requests-style
  // request()/send(), since session.get() is usually a dictionary (Flask's session).
  [
    "HTTP",
    /(?<![.\w$])(?:urlopen|fetch)\s*\(|\b(?:requests|httpx|axios|aiohttp|urllib3?|got|superagent)\.(?:post|get|put|patch|delete|request|urlopen)\s*\(|\b(?:conn|connection)\.(?:urlopen|request|send)\s*\(|\bsession\.(?:request|send)\s*\(|\bhttps?\.(?:get|request)\s*\(/,
  ],
  ["Remote driver", /\b(?:webdriver|driver|selenium)\.Remote\s*\(/i],
  ["Model API", /\b(?:completions|responses|embeddings|messages)\.create\s*\(|\.generate_content\s*\(|\bnew\s+(?:OpenAI|Anthropic)\s*\(|\bgenai\.Client\s*\(/],
  [
    "Database",
    /\b(?:psycopg2?|asyncpg|pymysql|sqlite3|redis|mongoose|pg|mysql)\.(?:connect|createClient|createPool|create_pool)\s*\(|\bcreate_engine\s*\(|\bnew\s+(?:PrismaClient|Pool|MongoClient)\s*\(|\bMongoClient\s*\(|\bsql\.Open\s*\(/,
  ],
  ["Cloud storage", /\bboto3\.(?:client|resource)\s*\(|\bnew\s+S3Client\s*\(|\bstorage\.Client\s*\(/],
  ["Messaging", /\b(?:producer\.send|channel\.basic_publish|client\.publish)\s*\(|\bCelery\s*\(|\bKafkaProducer\s*\(|\bpika\.BlockingConnection\s*\(/],
  ["Socket", /\b(?:socket\.create_connection|websockets?\.connect|net\.connect|net\.Dial)\s*\(/],
];

/** What a file with each role does, in words that follow "This part". */
const DOES: Record<string, string> = {
  ASGI: "answers requests passed in by an async web server",
  WSGI: "answers requests passed in by a Python web server",
  "HTTP transport": "sends requests over the network and reads the replies",
  "Request dispatch": "passes each request to the code that answers it",
  "Protocol server": "offers the project's features to other programs over a protocol such as MCP",
  "HTTP server": "starts the web server and listens for requests",
  "HTTP API": "sets up the web app and its API",
  Routing: "matches each request to the code that handles it",
  Middleware: "runs shared steps before and after each request",
  "Command line": "reads the commands and options typed in a terminal",
  Authentication: "checks who is making a request",
  "Session management": "keeps data between the steps of one session",
  Delegation: "forwards common calls to the objects that do the work",
  "Application factory": "creates the app and connects its pieces",
  "Public interface": "exposes the functions and classes other code imports",
  "Cookie handling": "reads and stores cookies",
  "Dependency resolution": "works out what a function needs and supplies it",
  "Schema generation": "builds the schema that describes the API",
  "Request preparation": "builds a request before it is sent",
  "View rendering": "turns templates and data into pages",
  Events: "sends events to the code that listens for them",
  HTTP: "calls other services over HTTP",
  "Remote driver": "controls a browser or device on another machine",
  "Model API": "sends prompts to an AI model and reads its answers",
  Database: "connects to the database",
  "Cloud storage": "reads and writes files in cloud storage",
  Messaging: "sends messages through a queue",
  Socket: "opens a network connection and exchanges data over it",
};
export const SIGNAL_ROLES = [...ROLES, ...REMOTE].map(([role]) => role);

/** One plain sentence on a part found by its roles, for a part the model gave no description of. */
export function describeRoles(roles: string[]): string {
  const does = roles.map((r) => DOES[r]).filter(Boolean).slice(0, 2);
  return does.length ? `This part ${does.join(" and ")}.` : `This part handles ${roles.slice(0, 2).join(" and ").toLowerCase() || "supporting work"}.`;
}

/** Descriptions saved by earlier analyses quote the code ("Routing: found at Blueprint( in app.py."): the same in words. */
export function plainDescription(description: string): string {
  const raw = /^([^:]+): found at .+ in \S+\.$/.exec(description);
  return raw ? describeRoles(raw[1].split(" & ")) : description;
}

/** At most this many signals go to the model. */
export const SIGNAL_LIMIT = 120;

/**
 * The first line of each role (and each kind of remote call) in each runtime file, skipping comments, docstrings,
 * imports and string-only lines.
 */
export function collectSignals(src: Pick<RepoSource, "files">, paths: Iterable<string>): Signal[] {
  const signals: Signal[] = [];
  for (const file of [...paths].sort()) {
    if (isDocumentationSource(file)) continue;
    const text = src.files.get(file)?.text;
    if (!text) continue;
    const facade = /(?:^|\/)index\./.test(file) ||
      (/(?:^|\/)__init__\.py$/.test(file) && !src.files.has(file.split("/").slice(0,-2).concat("__init__.py").join("/")));
    const found = new Set<string>();
    let quote = "";
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].length > 2000) continue; // packed or generated code
      const s = lines[i].trim();
      if (quote) {
        if (s.includes(quote)) quote = "";
        continue;
      }
      if (/^(?:'''|""")/.test(s)) {
        if (!s.slice(3).includes(s.slice(0, 3))) quote = s.slice(0, 3);
        continue;
      }
      if (!s || (!facade && s.startsWith("from ")) || /^(?:#(?!\[)|\/\/|\/\*|\*|['"`]|import |package )/.test(s)) continue;
      for (const [list, remote] of [[ROLES, false], [REMOTE, true]] as const) {
        for (const [role, re] of list) {
          if (role === "Public interface" ? !facade : s.startsWith("from ")) continue;
          if (found.has(role)) continue;
          const hit = s.match(re);
          if (!hit) continue;
          found.add(role);
          signals.push({ file, line: i + 1, role, call: hit[0].trim().slice(0, 80), remote });
        }
      }
    }
  }
  return signals.slice(0, SIGNAL_LIMIT);
}

/**
 * Files that hold real capabilities, with their roles (several roles in one file are one implementation, so one box):
 * most roles first, at most 10. A file whose only role is middleware wiring isn't an anchor.
 */
export function anchors(signals: Signal[]): [string, string[]][] {
  const byFile = new Map<string, string[]>();
  for (const s of signals) {
    if (s.remote) continue;
    const roles = byFile.get(s.file) ?? [];
    if (!roles.includes(s.role)) roles.push(s.role);
    byFile.set(s.file, roles);
  }
  return [...byFile]
    .filter(([, roles]) => roles.some((r) => r !== "Middleware"))
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, 10);
}
