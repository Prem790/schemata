# Schemata

**Describe a software system in plain English and get every UML diagram you need, checked, rendered and consistent with each other.**
Schemata designs the system once, draws all 14 UML diagram types from that one design, verifies each diagram with a real PlantUML renderer, repairs broken ones automatically, and learns from user feedback.

![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![PlantUML](https://img.shields.io/badge/PlantUML-server-yellowgreen)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![LLM](https://img.shields.io/badge/LLM-OpenAI%20%7C%20Gemini-412991)
![Tests](https://img.shields.io/badge/tests-302%20passing-brightgreen)

---

## Core features

- **All 14 UML 2.5 diagram types:** class, object, component, composite structure, deployment, package, use case, activity, state, sequence, communication, interaction overview, timing and profile.
- **Essentials first, at architecture level.** One design call first writes what we're building, the essential parties and parts a system of this kind can't work without (checked in code: each must be declared and used in a flow), each time limit with the exact events that start and stop the clock, and 3–5 visible assumptions. The design stays at 5–9 components and 1–3 flows, following published UML and C4 guidance (one scenario per sequence diagram, few participants, container-level components). An optional LLM architect review (`REVIEW_ROUNDS`, off by default) is available, but research found such passes slow and not reliably better than rules in the prompt.
- **Component and sequence diagrams drawn by code.** Both are generated from the design's flows, not by the model, so they always agree. The sequence diagram shows the main scenario only (people on the left, outside parties on the right, only meaningful replies, failures in `alt` boxes that end the flow); the component diagram labels each dependency with a few words.
- **Design first, draw second.** One structured design (actors, components, data, flows, deployment) is the single source of truth, so every diagram uses the same names and parts.
- **Verified, not just generated.** Every diagram is rendered by a real PlantUML server, checked for completeness (every element the design requires is drawn) and for UML rules. Broken diagrams are repaired automatically with the renderer's exact error.
- **Streaming.** Diagrams appear one by one as soon as each is ready.
- **Follow-ups that edit, not restart.** "Add email alerts" updates the design and redraws only the diagrams whose part changed; the rest are reused. Questions like "explain the timing diagram" get a text answer, with nothing redrawn.
- **Explained diagrams.** Each diagram comes with a short explanation and a "how to read it" line for people new to UML.
- **Feedback loop for RL.** 👍/👎 with tags and comments, a reward per diagram, and an export in [OpenPipe ART](https://github.com/OpenPipe/ART)'s trajectory format, plus a trainer script.
- **Exports and share links.** Each diagram as PNG, SVG, PlantUML, Mermaid (sequence, class, state, activity, component, package, deployment) or an editable draw.io file (component, deployment, package, class); each design as a PDF, a Markdown design document or a ZIP of everything. A read-only public link to one design version, which the owner can turn off at any time.
- **Production basics:** sign-in (email and password with an emailed code, Google, GitHub), per-user and app-wide usage limits, model fallback and timeouts, versioned chat history, Docker deployment with automatic HTTPS.

---

## Architecture

```mermaid
flowchart LR
  B["Browser<br/>(React UI)"] -- "POST /api/generate<br/>SSE events back" --> S["Next.js app server<br/>(checks, orchestrator)"]
  S -- "JSON in / JSON out" --> L["LLM<br/>OpenAI or Gemini"]
  S -- "PlantUML in / SVG or error out" --> P["PlantUML server<br/>(Docker)"]
  S -- "SQL" --> D[("PostgreSQL<br/>users, chats, versions,<br/>diagrams, feedback, limits")]
  D -. "JSONL export" .-> T["ART trainer<br/>(offline, Python)"]
```

**One prompt, from click to diagrams:**

```mermaid
sequenceDiagram
  participant UI as Browser
  participant API as /api/generate
  participant LLM as LLM
  participant PU as PlantUML
  participant DB as Postgres

  UI->>API: prompt + diagram types
  API->>DB: check login + usage limits, create conversation and version
  API-->>UI: event: conversation
  API->>LLM: design call: essentials, constraints, assumptions, then the design
  API->>API: normalize flows, check the design in code
  opt problems found
    API->>LLM: design fix (a short patch)
  end
  API-->>UI: event: spec
  par one diagram at a time each, in parallel
    API->>API: component and sequence: generated from the design by code
    API->>LLM: other types: draw diagram (PlantUML + explanation)
    API->>API: fix known syntax slips, pre-check
    API->>PU: render
    PU-->>API: SVG, or error + line number
    opt syntax error or missing elements
      API->>LLM: repair with the exact error
    end
    API->>DB: save diagram
    API-->>UI: event: diagram_completed
  end
  API->>DB: finish version
  API-->>UI: event: done
```

**Follow-ups** in the same chat: a quick check decides whether the message is a **question** (answered in text) or a **change**. A change edits the saved design, then each diagram is **reused** (its part of the design didn't change: no model call), **updated** (the model edits the previous diagram) or drawn **new**. An unrelated system in the same chat is detected and designed from scratch as a separate "design line".

### The four technical questions

| Question | Answer |
| --- | --- |
| How is UML rendered in the UI? | The LLM writes PlantUML; a self-hosted PlantUML server renders SVG on the backend; the browser shows it as an `<img>`, so diagram content can never run scripts. Code view, copy and `.svg` / `.puml` downloads per diagram. |
| How is syntax controlled and verified? | Structured JSON output (schema-checked) → known mistakes fixed in code → pre-check → the real renderer is the judge → repair with the exact error and line (max 2) → completeness and UML-rule checks (max 1 quality repair) → the best valid version is kept. |
| How is latency kept low? | One design, then all diagrams in parallel; streaming per diagram; the design covers only what the chosen diagrams need; fixes are short patches; code fixes before LLM repairs; unchanged diagrams reused on follow-ups; model fallback, a circuit breaker and timeouts. |
| How is feedback collected for the RL trainer? | Per-diagram 👍/👎 + tags + comment in Postgres, next to the exact prompts and outputs of every attempt; a reward mixing human and automatic quality; `GET /api/feedback/export` returns ART `TrajectoryGroup`s as JSON Lines. |

---

## Setup & install (run it locally)

**You need:** Node.js 22+, Docker Desktop, and **one** LLM API key: OpenAI *or* Google Gemini. No key? Use the mock mode below.

```bash
git clone https://github.com/Prem790/schemata.git
cd schemata
cp .env.example .env            # then fill in your key (see the table below)
docker compose up -d            # PlantUML server on :8080 and Postgres on :5433
npm install
npm run check-key               # optional: checks your LLM key and model
npm run dev                     # http://localhost:3000
```

Open http://localhost:3000, sign up, and describe a system. In development the sign-up code is printed in the server log (no email setup needed). The database tables are created automatically on first use.

### Environment variables (`.env`)

Only the first block is needed to start. Never commit `.env`.

| Variable | Needed? | What it is / where to get it |
| --- | --- | --- |
| `LLM_PROVIDER` | Yes | `openai`, `gemini`, or `mock` (canned diagrams, no key needed) |
| `OPENAI_API_KEY` | If `openai` | Create one at [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
| `OPENAI_MODEL` | Optional | Default `gpt-5.4-mini` |
| `GEMINI_API_KEY` | If `gemini` | Create one at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL` | Optional | Main model and a backup used when the main one is overloaded |
| `LLM_PRICES` | Recommended | Model prices for cost tracking, USD per million input/output tokens, e.g. `gpt-5.4-mini=0.25/2.00`. Each generation's model calls, tokens, time and cost are stored in `llm_calls` and `generation_events` |
| `SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | Optional | Error tracking (Sentry). The DSN turns it on; the other three upload source maps at build time. Rebuild after changing |
| `POSTHOG_KEY`, `POSTHOG_HOST` | Optional | Product analytics (PostHog, cookieless). Rebuild after changing |
| `GITHUB_TOKEN` | For repository diagrams | Fine-grained token, public repositories read-only. Used by the app and the worker to read public repositories |
| `ADMIN_EMAILS`, `ADMIN_TIME_ZONE` | Optional | Who can open `/admin` (usage, errors and model spend per day), and the time zone its days use (default `Asia/Kolkata`) |
| `PLANTUML_URL` | Preset | `http://localhost:8080` (the Docker container above) |
| `DATABASE_URL` | Preset | `postgres://uml:uml@localhost:5433/uml_chat` (the Docker container above). Remove it to run without saving (no sign-in, no history) |
| `SESSION_SECRET` | Production | Signs and encrypts sign-in cookies and state. 32+ random characters: `openssl rand -hex 24` |
| `APP_URL` | Production | Public address, e.g. `https://schemata.co.in` (sign-in redirects and email links) |
| `SES_REGION`, `EMAIL_FROM`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Production | Amazon SES for sign-up and password-reset codes. Without them, development prints codes in the server log |
| `GOOGLE_CLIENT_ID` / `_SECRET`, `GITHUB_CLIENT_ID` / `_SECRET` | Optional | OAuth apps for "Continue with Google / GitHub". Callback: `<APP_URL>/api/auth/callback/google` (or `/github`) |
| `API_TOKEN` | Optional | Lets scripts (curl, the benchmark) call the API without signing in: `openssl rand -hex 24` |
| `EXPORT_TOKEN` | Optional | Protects the training-data export: `openssl rand -hex 24` |
| `REVIEW_ROUNDS` | Optional | Optional LLM architect review rounds (default 0 = off) |
| `CODE_DRAWN_TYPES` | Optional | Diagram types generated from the design by code (default: every type except `object`; a type whose design section is empty falls back to the model; empty = the model draws them all) |
| `RATE_*`, `*_TIMEOUT_MS`, `MAX_*` | Optional | Usage limits, timeouts and repair limits; defaults are in `.env.example` |

**Quick try without any key:** set `LLM_PROVIDER=mock` and restart `npm run dev`.

### Tests and benchmark

```bash
npm test                                    # unit tests
TEST_DATABASE_URL=postgres://uml:uml@localhost:5433/uml_chat_test npm test   # + database tests (create the uml_chat_test database first)
npm run bench -- --delay 10                 # latency and quality benchmark against the running app
npm run bench -- --compare bench-results/<earlier-run>.json                  # compare two runs (e.g. OpenAI vs Gemini)
npm run eval                                # correctness eval: 13 one-line prompts from different domains, essentials + architecture checks
```

---

## Usage / API

`POST /api/generate` is the main entry point. It needs a signed-in browser, or your `API_TOKEN` plus a `user_email`:

```bash
curl -N -X POST http://localhost:3000/api/generate \
  -H "Authorization: Bearer $API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "A compliance tool that pulls new SEBI circulars, finds gaps against our controls and alerts the compliance team.",
    "diagram_types": ["sequence", "component"],
    "user_email": "me@example.com"
  }'
```

- **Response:** a Server-Sent Events stream: `conversation`, `started`, `spec`, `diagram_started`, `diagram_repairing`, `diagram_completed` / `diagram_failed`, `answer` (for questions), `done`. Add `?stream=false` for one JSON response at the end.
- **Follow-up:** send the same request with `"conversation_id"` from the `conversation` event and a new prompt ("add email alerts…", or "explain the sequence diagram").
- **Diagram names** are forgiving (`sequential` → `sequence`, `flowchart` → `activity`). Up to 6 types per request.
- **Sign-in:** [Better Auth](https://www.better-auth.com) under `/api/auth/*` (sign-up, sign-in, emailed codes, Google and GitHub callbacks, sign-out).
- **Exports:** `GET /api/diagrams/:id/export?format=png|svg|puml|mmd|drawio` and `GET /api/versions/:id/export?format=pdf|md|zip` (owner, or `&share=<token>`).
- **Share links:** `GET/POST/DELETE /api/versions/:id/share` (owner); the public page is `/s/<token>`.
- **Guest mode:** without an account, `POST /api/generate` needs a Cloudflare Turnstile token (`turnstile_token`), allows 4 diagram types and 3 designs per browser (10 per network) a day, saves nothing, and returns the chat as a signed token (`guest_state`) to send back with a follow-up. `GET /api/guest/usage` says how many are left; after sign-in, `POST /api/guest/import` saves the guest chat to the account. Code in `lib/guest`.
- **Other endpoints:** `GET /api/session` (who is signed in, which sign-in buttons to show), `GET /api/conversations`, `GET/DELETE /api/conversations/:id`, `POST/DELETE /api/feedback`, `GET /api/feedback/export` (Bearer `EXPORT_TOKEN`), `GET /api/health`.

---

## Feedback and reinforcement learning

- **Collect:** 👍/👎 on every diagram; 👎 asks what was wrong (wrong arrows, missing element, wrong notation, messy layout, didn't render) plus an optional comment.
- **Reward** in [−1, 1]: automatic `1 − 0.15·repairs − 0.1·missing − 0.05·rule issues − 0.1·open design issues` (−1 if it never rendered); when rated, `0.7 · human + 0.3 · automatic`.
- **Export:** each diagram's attempts become an ART `Trajectory` (system prompt → request → model output → renderer feedback → next attempt), grouped by design + diagram type for GRPO.
- **Trainer:** [`trainer/`](trainer/README.md) checks the export (`--dry-run`, no GPU) or trains an open model on a GPU (`--mode sft` / `--mode grpo`).
- **Used right away:** the most common complaints for a diagram type are added to the drawing prompt, so feedback helps before any training.

---

## Deployment

One small server (AWS Lightsail, 2 GB) runs everything with Docker Compose: the app, PlantUML (locked down so diagram code can't read files or URLs), Postgres and Caddy (automatic HTTPS).

The server never builds. Every push to `main` runs the tests on GitHub Actions ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)), builds the image and publishes it to GitHub Container Registry as `ghcr.io/prem790/schemata:latest` and `:sha-<short commit id>`. Build-time values (Sentry and PostHog keys, the source-map upload token) are repository secrets.

```bash
# once: copy the env file and log in to the registry with a token that can only read packages
cp deploy/production.env.example .env.production   # fill in keys and secrets
echo <token> | docker login ghcr.io -u <github user> --password-stdin

# each deploy
docker compose -f docker-compose.prod.yml --env-file .env.production pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d
```

Roll back by setting `IMAGE_TAG=sha-<short commit id>` in `.env.production` and running the same two commands.

**Repository diagrams.** `schemata.co.in/<owner>/<repo>` (the GitHub address with the domain swapped; `/r/<owner>/<repo>` for owners named like our own pages) shows a public repository's diagram. Nothing is analysed until someone clicks *Generate diagram* (guests pass Turnstile on that click). The worker reads the tree (up to 5,000 entries, skipping dependencies, build output, lock files and media), the README and up to 40 key files (about 300 KB), makes one model call (`repo_analysis`, recorded in `llm_calls`), checks the answer (Zod, at most 30 parts and 8 groups, every path must exist, GitHub links built by code) and lays it out with ELK. One analysis per repository and commit; GitHub is asked about newer commits at most every 10 minutes (with ETags), and an outdated diagram offers *Refresh*. The page shows an interactive canvas (React Flow; select a box to see its files), PNG, SVG and Mermaid downloads and a link-preview image. Only analysed repositories with 10+ stars are indexed, listed at `/repos` and in the sitemap.

**Use your own AI.** With `TENSORPASS_SITE_KEY` set, the Ask tab also offers a chat answered by the visitor's own AI account through [TensorPass AI Connect](https://github.com/tensorpass/aiconnect). Their AI reads the repository with three read-only tools of the MCP server at `/api/mcp/<owner>/<repo>`: `get_repo_overview`, `get_part` and `read_file` (only files the analysis names, at the analysed commit). No question in that chat calls our model. The server allows 60 requests a minute per address.

The same image runs two containers: `app` (the website) and `worker` (`node worker.js`, background jobs such as repository analyses; 512 MB memory cap, at most `WORKER_CONCURRENCY` jobs at once). Jobs live in the `jobs` table and are claimed with `FOR UPDATE SKIP LOCKED`; failed jobs are retried up to 3 times with a growing wait, and jobs left running by a stopped worker go back in the queue. Run the worker locally with `npm run worker` (in a second terminal, next to `npm run dev`; run it again after changing worker code).

Nightly database backups: [`deploy/backup.sh`](deploy/backup.sh).

---

## Project structure

```
app/api/            generate (SSE), auth (Better Auth), session, conversations, feedback (+ export), health
app/login, signup   Sign-in pages; app/privacy, app/terms; app/s/[token] shared designs
components/         Chat UI: sidebar, composer, diagram cards, answers, sign-in card
lib/generation/     Orchestrator, design checks and patches, update planning, timing
lib/llm/            Provider interface, OpenAI, Gemini and mock providers, prompts
lib/uml/            Diagram types and guides, syntax fixes, coverage and lint checks, renderer client
lib/auth/           Better Auth setup (server) and client
lib/export/         Mermaid, draw.io, Markdown, PDF and ZIP exports (read from the drawn PlantUML)
lib/email/          Amazon SES sender and email templates
lib/db/             Postgres pool, migrations, queries, usage limits
lib/feedback/       Rewards and ART export
trainer/            ART trainer (Python)
scripts/            Benchmark, correctness eval, key check
deploy/             Caddyfile, production env template, backup script
tests/              Vitest tests (npm test)
```

## Scripts

`npm run dev` · `npm run build` · `npm test` · `npm run typecheck` · `npm run check-key` · `npm run bench` · `npm run eval`
