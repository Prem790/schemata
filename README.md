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
- **Endpoints:** `GET/POST/DELETE /api/session`, `GET /api/conversations`, `GET/DELETE /api/conversations/:id`,
  `POST/DELETE /api/feedback`, `GET /api/feedback/export`.
- Without `DATABASE_URL` the app still generates diagrams; nothing is saved.

Integration tests run against a real database when `TEST_DATABASE_URL` is set.

## Updating a design (follow-ups)

A follow-up message in an existing chat **edits the latest design** instead of starting over:

1. The model gets the previous spec plus the requested change and returns the updated spec, keeping
   untouched parts exactly as they were.
2. Code compares the two specs and lists what changed (`+ component NotificationService`, `~ entity Loan`, …).
3. Each requested diagram is planned: **reused** if the part of the spec it draws didn't change (no LLM call),
   **updated** (the model edits the previous diagram's code) if it did or if the message names that diagram,
   and **new** if the previous version didn't have that type.

If a follow-up describes a **different, unrelated system**, the model says so (`relation: "new_system"`) and code
double-checks it by comparing element names between the two designs. The new system is then designed from scratch
(no diff, all diagrams new), and the chat suggests starting a new chat.

A chat can hold several designs (**design lines**). When a chat has more than one, a small routing call picks
which design a follow-up is about, so you can switch to another system and later come back: "add idle fees"
updates the EV design even after a hotel design was added in between.

Every version is stored separately (v1, v2, …) with its changes and per-diagram plan, so earlier outputs stay
exactly as they were. Over the API, send `"conversation_id"` with the follow-up prompt.

## Feedback and reinforcement learning (case 3)

**Collect.** Every diagram has 👍 / 👎. A 👎 asks what was wrong (tags such as "wrong arrows" or "missing element",
plus an optional comment). One rating per user per diagram, saved in a `feedback` table; rating a diagram that was
reused unchanged counts for the original.

**Store what training needs.** Each generation already keeps the exact system and user prompts the model saw, its raw
output, every repair attempt with the renderer's or checker's message, and quality metrics. That is a complete
rollout: prompt → output → environment feedback → next attempt.

**Reward** in [-1, 1]: automatic from measured quality (`1 − 0.15·repairs − 0.1·missing − 0.05·rule issues`, −1 if it
never rendered); when rated, `0.7 · user rating + 0.3 · automatic`.

**Hand-off to the RL trainer.** `GET /api/feedback/export` (Bearer `EXPORT_TOKEN`) returns JSON Lines in OpenPipe
ART's format: `TrajectoryGroup`s of `Trajectory` objects (`messages_and_choices`, `reward`, `metrics`, `metadata`),
grouped by chat design + diagram type so GRPO can compare attempts. `?format=summary` gives counts.

**The RL container.** [`trainer/`](trainer/README.md) loads the export into real `art.TrajectoryGroup` objects and
reports stats (`--dry-run`, no GPU), or trains an open model on a GPU (`--mode sft` / `--mode grpo`), with a Dockerfile.
ART trains open-weight models (e.g. Qwen), not Gemini; the trained model can be served and plugged in as a provider.

**Learning right away.** Before drawing a diagram, the model is shown the problems users flagged most for that type
(and the user's own recent comments), so feedback improves output today, without waiting for training.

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
