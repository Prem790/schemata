# UML Chat

A chat platform that turns a software design prompt into **validated, rendered UML diagrams**.
The LLM writes PlantUML, a PlantUML server renders it to SVG (and acts as the syntax judge),
and broken diagrams are repaired automatically. Results stream to the UI one diagram at a time.

> Status: **step 1** — generation, validation, repair, streaming and the UI.
> Next steps: users and conversations, versioned updates, feedback and the ART export.

## Quick start

Requirements: Node.js 22+, Docker Desktop.

```bash
cp .env.example .env          # then put your GEMINI_API_KEY in .env
docker compose up -d          # starts the PlantUML server (8080) and Postgres (5433)
npm install
npm run dev                   # http://localhost:3000
```

No API key yet? Set `LLM_PROVIDER=mock` in `.env` to try the full pipeline with canned diagrams.

Check the setup: `curl localhost:3000/api/health`

## API

`POST /api/generate` accepts the assignment's input format:

```bash
curl -N -X POST http://localhost:3000/api/generate \
  -H 'Content-Type: application/json' \
  -d '{
    "prompt": "I am working on a compliance monitoring solution which will pull in the latest circulars from SEBI and parse them...",
    "diagram_types": ["sequential", "component"]
  }'
```

- Default response: a **Server-Sent Events** stream with `started`, `spec`, `diagram_started`,
  `diagram_repairing`, `diagram_completed` / `diagram_failed` and `done` events.
- Add `?stream=false` to receive a single JSON response when everything is finished.
- Diagram type names are normalised (`sequential` → `sequence`, `flowchart` → `activity`, …).
  Unsupported names return `400` with the list of supported types.

Supported types: class, object, component, composite structure, deployment, package, use case,
activity, state, sequence, communication, interaction overview, timing, profile (all 14 UML 2.5 types).

## Users and saved chats

With `DATABASE_URL` set (Postgres), every generation is saved. Tables are created automatically on first use.

- **Users:** first visit asks for a name and email (no password); a cookie signed with `SESSION_SECRET` keeps
  you signed in. API clients can send `"user_email"` instead.
- **Conversations and versions:** each prompt in a chat is stored as a new, immutable version (v1, v2, …) with
  its spec and every diagram (code, SVG, checks, repair attempts). Send `"conversation_id"` to continue a chat.
- **Endpoints:** `GET/POST/DELETE /api/session`, `GET /api/conversations`, `GET/DELETE /api/conversations/:id`.
- Without `DATABASE_URL` the app still generates diagrams; nothing is saved.

Integration tests run against a real database when `TEST_DATABASE_URL` is set.

## How it works

1. **Design spec first.** One LLM call turns the prompt into a structured spec (goals, actors, components,
   data stores, entities, flows, deployment nodes), validated with Zod and then checked by code for
   consistency (every goal covered, every component used, a source for the user's existing setup, one
   main database). Problems get one LLM fix call plus deterministic clean-ups. Every diagram is drawn from this
   spec, so names stay consistent across diagrams.
2. **Diagrams in parallel.** One focused LLM call per diagram type, with type-specific PlantUML
   rules, structured JSON output, and low temperature.
3. **Validate and repair.** Known LLM syntax slips are fixed in code first. Then a real render on the
   PlantUML server is the syntax judge; its error and line number go back to the LLM for a targeted fix.
   Diagrams that render are also checked for quality: every element from the spec must appear, and
   component diagrams must follow UML interface rules. Problems trigger a quality repair. At most two
   repairs per diagram; the best valid attempt is kept, and one failing diagram never affects the others.
4. **Stream.** Each diagram is sent to the browser the moment it's ready.

### The four technical questions

| Question | Answer |
| --- | --- |
| How is UML generated and rendered on the UI? | The LLM writes PlantUML (covers nearly all 14 UML types). A self-hosted PlantUML server renders SVG, shown through an `<img>` so diagram content can't run scripts. Code view and SVG/.puml downloads per diagram. |
| How are syntax issues controlled and verified? | Structured JSON output validated with Zod → pre-checks → the PlantUML renderer is the source of truth → automatic repair loop with the exact error and line (max 2) → clear per-diagram failure. |
| How is latency minimised? | Spec once, then all diagrams in parallel; streaming per diagram; Gemini 2.5 Flash with thinking disabled for diagram calls; short type-specific prompts; per-stage timings returned in the `done` event. Caching and incremental updates come in the next step. |
| How is feedback collected for the RL trainer? | Next step: per-diagram thumbs up/down + comments stored in Postgres with the exact LLM messages, exported as ART trajectories. |

## Project structure

```
app/api/generate     SSE endpoint (spec → parallel diagrams → render → repair)
app/api/health       Checks the PlantUML server and LLM configuration
components/          Generator form and diagram cards
lib/generation/      Orchestrator
lib/llm/             Provider interface, Gemini provider, mock provider, prompts
lib/uml/             Diagram types and aliases, pre-checks, PlantUML renderer client
tests/               Vitest unit tests (npm test)
```

## Scripts

`npm run dev` · `npm run build` · `npm test` · `npm run typecheck`
