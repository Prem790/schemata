/**
 * Schema migrations, applied in order on first database use and recorded in schema_migrations.
 * Append new migrations; never edit one that has shipped.
 *
 * users ─< conversations ─< versions ─< diagrams
 * A version is one prompt and everything generated for it. Versions are never changed after they
 * finish, so earlier outputs (and any feedback on them) stay exactly as the user saw them.
 */
export const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: "001_init",
    sql: `
      CREATE TABLE users (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email       text NOT NULL UNIQUE,
        name        text,
        created_at  timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE conversations (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title       text NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        deleted_at  timestamptz            -- soft delete: keeps data (and future feedback) for training
      );
      CREATE INDEX conversations_user_recent ON conversations (user_id, updated_at DESC) WHERE deleted_at IS NULL;

      CREATE TABLE versions (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id    uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        version_no         int  NOT NULL,
        parent_version_id  uuid REFERENCES versions(id),
        prompt             text NOT NULL,
        diagram_types      text[] NOT NULL,
        status             text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'partial', 'failed')),
        spec               jsonb,
        spec_issues        jsonb NOT NULL DEFAULT '[]',
        spec_auto_added    jsonb NOT NULL DEFAULT '[]',
        spec_fixed         boolean NOT NULL DEFAULT false,
        spec_ms            int,
        model              text,
        prompt_version     text,
        timings            jsonb,
        total_ms           int,
        error              text,
        created_at         timestamptz NOT NULL DEFAULT now(),
        UNIQUE (conversation_id, version_no)
      );

      CREATE TABLE diagrams (
        id          uuid PRIMARY KEY,
        version_id  uuid NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
        type        text NOT NULL,
        status      text NOT NULL CHECK (status IN ('ok', 'repaired', 'failed')),
        plantuml    text,
        svg         text,
        error       text,
        required    jsonb NOT NULL DEFAULT '[]',
        missing     jsonb NOT NULL DEFAULT '[]',
        issues      jsonb NOT NULL DEFAULT '[]',
        repairs     int NOT NULL DEFAULT 0,
        attempts    jsonb NOT NULL DEFAULT '[]',   -- every draft, error and repair: training signal later
        latency_ms  int,
        tokens_in   int,
        tokens_out  int,
        created_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX diagrams_by_version ON diagrams (version_id);
    `,
  },
  {
    id: "002_updates",
    sql: `
      -- Case 2: a follow-up edits the previous version's design instead of starting over.
      ALTER TABLE versions ADD COLUMN effective_prompt text;                 -- original request + every change so far
      ALTER TABLE versions ADD COLUMN changes jsonb NOT NULL DEFAULT '[]';   -- what changed vs the parent version
      ALTER TABLE versions ADD COLUMN plan jsonb NOT NULL DEFAULT '[]';      -- per diagram: new / update / reuse
      ALTER TABLE diagrams ADD COLUMN mode text NOT NULL DEFAULT 'new' CHECK (mode IN ('new', 'updated', 'reused'));
      ALTER TABLE diagrams ADD COLUMN source_diagram_id uuid REFERENCES diagrams(id);
    `,
  },
  {
    id: "003_relation",
    sql: `
      -- new: first design in a chat; update: edited the previous version; new_system: unrelated request in the
      -- same chat, designed from scratch.
      ALTER TABLE versions ADD COLUMN relation text NOT NULL DEFAULT 'new' CHECK (relation IN ('new', 'update', 'new_system'));
    `,
  },
  {
    id: "004_design_lines",
    sql: `
      -- A chat can hold several designs ("lines"): each unrelated system starts a new line, and a follow-up
      -- updates the line it refers to, not just the latest message.
      ALTER TABLE versions ADD COLUMN line_no int;
      UPDATE versions v SET line_no = sub.ln
        FROM (SELECT id, 1 + SUM(CASE WHEN relation = 'new_system' THEN 1 ELSE 0 END)
                       OVER (PARTITION BY conversation_id ORDER BY version_no) AS ln
                FROM versions) sub
       WHERE v.id = sub.id AND v.spec IS NOT NULL;
    `,
  },
  {
    id: "005_feedback",
    sql: `
      -- Case 3: users rate diagrams. One rating per user per diagram (re-rating replaces it).
      CREATE TABLE feedback (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        diagram_id  uuid NOT NULL REFERENCES diagrams(id) ON DELETE CASCADE,
        rating      smallint NOT NULL CHECK (rating IN (-1, 1)),
        tags        text[] NOT NULL DEFAULT '{}',
        comment     text,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        UNIQUE (user_id, diagram_id)
      );
      CREATE INDEX feedback_by_diagram ON feedback (diagram_id);
    `,
  },
  {
    id: "006_rate_limits",
    sql: `
      -- One row per generation request, for rate limits (per user, per IP, whole app) and "one at a time per user".
      CREATE TABLE generation_events (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
        ip           text,
        via_api_key  boolean NOT NULL DEFAULT false,
        started_at   timestamptz NOT NULL DEFAULT now(),
        finished_at  timestamptz
      );
      CREATE INDEX generation_events_user ON generation_events (user_id, started_at DESC);
      CREATE INDEX generation_events_ip ON generation_events (ip, started_at DESC);
      CREATE INDEX generation_events_time ON generation_events (started_at DESC);
    `,
  },
  {
    id: "007_answers_explanations",
    sql: `
      -- A follow-up that only asks a question gets a text answer instead of new diagrams.
      ALTER TABLE versions ADD COLUMN answer text;
      ALTER TABLE versions DROP CONSTRAINT IF EXISTS versions_relation_check;
      ALTER TABLE versions ADD CONSTRAINT versions_relation_check CHECK (relation IN ('new', 'update', 'new_system', 'question'));
      -- A short, plain-language explanation of each diagram, written by the model with the diagram.
      ALTER TABLE diagrams ADD COLUMN explanation text;
    `,
  },
  {
    id: "008_auth",
    sql: `
      -- Sign-in with Better Auth: email and password (verified with an emailed code), Google and GitHub.
      -- Better Auth uses our users table directly, so user ids (and every chat, rating and limit attached to them)
      -- stay the same. Its own tables are prefixed auth_.
      ALTER TABLE users ADD COLUMN email_verified boolean NOT NULL DEFAULT false;
      ALTER TABLE users ADD COLUMN image text;
      ALTER TABLE users ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

      -- Users from the old email-only sign-in. Better Auth links a Google or GitHub sign-in (with that provider's
      -- verified email) only to a user whose email is marked verified, so these are marked verified to keep their
      -- history. Nobody can get into one of these accounts without proving the email: they have no password, old
      -- sessions are no longer read, and a password can only be set with a code sent to the email.
      UPDATE users SET email_verified = true;
      -- Better Auth expects a name.
      UPDATE users SET name = split_part(email, '@', 1) WHERE name IS NULL OR btrim(name) = '';

      CREATE TABLE auth_sessions (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token       text NOT NULL UNIQUE,
        expires_at  timestamptz NOT NULL,
        ip_address  text,
        user_agent  text,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX auth_sessions_user ON auth_sessions (user_id);

      -- One row per way a user signs in: provider_id is "credential" (password hash in password), "google" or "github".
      CREATE TABLE auth_accounts (
        id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id                   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider_id               text NOT NULL,
        account_id                text NOT NULL,
        password                  text,
        access_token              text,
        refresh_token             text,
        id_token                  text,
        access_token_expires_at   timestamptz,
        refresh_token_expires_at  timestamptz,
        scope                     text,
        created_at                timestamptz NOT NULL DEFAULT now(),
        updated_at                timestamptz NOT NULL DEFAULT now(),
        UNIQUE (provider_id, account_id)
      );
      CREATE INDEX auth_accounts_user ON auth_accounts (user_id);

      -- Short-lived values: hashed email codes (with their attempt count) and OAuth state.
      CREATE TABLE auth_verifications (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        identifier  text NOT NULL,
        value       text NOT NULL,
        expires_at  timestamptz NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX auth_verifications_identifier ON auth_verifications (identifier);
    `,
  },
  {
    id: "009_share_links",
    sql: `
      -- A read-only public link to one design version (/s/<token>). The token is random and unguessable; turning a
      -- link off sets revoked_at, and deleting the chat (soft delete) also stops every link to it.
      CREATE TABLE share_links (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        token       text NOT NULL UNIQUE,
        version_id  uuid NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
        created_by  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at  timestamptz NOT NULL DEFAULT now(),
        revoked_at  timestamptz
      );
      -- At most one live link per version.
      CREATE UNIQUE INDEX share_links_active_version ON share_links (version_id) WHERE revoked_at IS NULL;
    `,
  },
  {
    id: "010_guest_events",
    sql: `
      -- Guest mode: generations by visitors without an account, counted by an anonymous signed browser id.
      ALTER TABLE generation_events ADD COLUMN guest_id uuid;
      CREATE INDEX generation_events_guest ON generation_events (guest_id, started_at DESC) WHERE guest_id IS NOT NULL;
    `,
  },
  {
    id: "011_llm_calls",
    sql: `
      -- Cost tracking: how each generation ended, how long it took and what it cost, plus one row per model call.
      -- Cost is in USD from LLM_PRICES at the time of the call (NULL when the model had no price set).
      ALTER TABLE generation_events
        ADD COLUMN status     text,
        ADD COLUMN total_ms   int,
        ADD COLUMN llm_calls  int,
        ADD COLUMN tokens_in  int,
        ADD COLUMN tokens_out int,
        ADD COLUMN cost_usd   numeric(12, 6);
      CREATE TABLE llm_calls (
        id            bigserial PRIMARY KEY,
        event_id      uuid NOT NULL REFERENCES generation_events(id) ON DELETE CASCADE,
        purpose       text NOT NULL,
        diagram_type  text,
        model         text NOT NULL,
        tokens_in     int NOT NULL,
        tokens_out    int NOT NULL,
        ms            int NOT NULL,
        ok            boolean NOT NULL,
        cost_usd      numeric(12, 6),
        created_at    timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX llm_calls_event ON llm_calls (event_id);
      CREATE INDEX llm_calls_time ON llm_calls (created_at DESC);
    `,
  },
  {
    id: "012_repos_and_jobs",
    sql: `
      -- Repository analyses (Phase 2). Runs are counted per kind: 'design' (prompt to diagrams) or 'repo'.
      ALTER TABLE generation_events ADD COLUMN kind text NOT NULL DEFAULT 'design' CHECK (kind IN ('design', 'repo'));
      CREATE INDEX generation_events_kind ON generation_events (kind, started_at DESC);

      -- A public GitHub repository as GitHub names it, with what we last saw of it. The ETags make GitHub's
      -- "unchanged" answers free; last_checked_at throttles the "is there a newer commit" check.
      CREATE TABLE repos (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner            text NOT NULL,
        name             text NOT NULL,
        description      text,
        stars            int NOT NULL DEFAULT 0,
        default_branch   text,
        latest_sha       text,
        etag_repo        text,
        etag_commit      text,
        last_checked_at  timestamptz,
        created_at       timestamptz NOT NULL DEFAULT now(),
        updated_at       timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX repos_full_name ON repos (lower(owner), lower(name));

      -- One analysis per repository and commit: the checked graph, its layout and the write-up.
      CREATE TABLE repo_analyses (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        repo_id     uuid NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
        sha         text NOT NULL,
        graph       jsonb NOT NULL,
        layout      jsonb,
        notes       jsonb NOT NULL DEFAULT '[]',
        read_stats  jsonb,
        model       text,
        created_at  timestamptz NOT NULL DEFAULT now(),
        UNIQUE (repo_id, sha)
      );
      CREATE INDEX repo_analyses_latest ON repo_analyses (repo_id, created_at DESC);

      -- Background jobs, run by the worker container. A dedupe key makes two clicks on the same repo and commit
      -- share one job while it is queued or running.
      CREATE TABLE jobs (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        kind          text NOT NULL,
        payload       jsonb NOT NULL,
        status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
        attempts      int NOT NULL DEFAULT 0,
        max_attempts  int NOT NULL DEFAULT 3,
        run_after     timestamptz NOT NULL DEFAULT now(),
        locked_at     timestamptz,
        locked_by     text,
        progress      text,
        error         text,
        result        jsonb,
        dedupe_key    text,
        event_id      uuid REFERENCES generation_events(id) ON DELETE SET NULL,
        created_at    timestamptz NOT NULL DEFAULT now(),
        updated_at    timestamptz NOT NULL DEFAULT now(),
        finished_at   timestamptz
      );
      CREATE INDEX jobs_ready ON jobs (run_after) WHERE status = 'queued';
      CREATE UNIQUE INDEX jobs_active_dedupe ON jobs (dedupe_key) WHERE status IN ('queued', 'running');
    `,
  },
  {
    id: "013_engine_versions",
    sql: `
      -- One analysis per repository, commit and engine version: improving the engine keeps earlier results for
      -- comparison. Mock-model results are marked and never served as a real analysis in production.
      ALTER TABLE repo_analyses
        ADD COLUMN engine_version int NOT NULL DEFAULT 1,
        ADD COLUMN is_mock boolean NOT NULL DEFAULT false,
        ADD COLUMN total_ms int,
        ADD COLUMN cost_usd numeric(12, 6);
      UPDATE repo_analyses SET is_mock = true WHERE model = 'mock-model';
      ALTER TABLE repo_analyses DROP CONSTRAINT repo_analyses_repo_id_sha_key;
      ALTER TABLE repo_analyses ADD CONSTRAINT repo_analyses_repo_sha_engine UNIQUE (repo_id, sha, engine_version);

      -- Runs that never count towards any limit (admin regenerations, command-line test runs).
      ALTER TABLE generation_events ADD COLUMN uncounted boolean NOT NULL DEFAULT false;
    `,
  },
  {
    id: "014_repo_facts_insights",
    sql: `
      -- Engine v2: facts read from the code (stack, entry points, run commands...) and the model's checked notes
      -- (how it works, flows, start here, folder and file descriptions...). Null for engine v1 analyses.
      ALTER TABLE repo_analyses ADD COLUMN facts jsonb, ADD COLUMN insights jsonb;
    `,
  },
  {
    id: "015_repository_questions",
    sql: `
      ALTER TABLE generation_events DROP CONSTRAINT generation_events_kind_check;
      ALTER TABLE generation_events ADD CONSTRAINT generation_events_kind_check CHECK (kind IN ('design','repo','repo_chat'));
      CREATE TABLE repo_answers (
        event_id uuid PRIMARY KEY REFERENCES generation_events(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        repo_id uuid NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
        sha text NOT NULL, question text NOT NULL, answer jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX repo_answer_history ON repo_answers(user_id,repo_id,sha,created_at DESC);
    `,
  },
  {
    id: "015b_spend_alerts",
    sql: `
      CREATE INDEX generation_events_finished ON generation_events (finished_at);
      CREATE TABLE IF NOT EXISTS spend_alerts (utc_day date PRIMARY KEY);
    `,
  },
  {
    id: "016_feedback",
    sql: `
      CREATE TABLE site_feedback (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid REFERENCES users(id) ON DELETE CASCADE,
        guest_id uuid,
        email text,
        rating smallint CHECK (rating BETWEEN 1 AND 5),
        message text NOT NULL CHECK (length(message) BETWEEN 1 AND 2000),
        path text NOT NULL, user_agent text, ip_hash text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK (num_nonnulls(user_id, guest_id) = 1)
      );
      CREATE INDEX site_feedback_recent ON site_feedback(created_at DESC);
      CREATE INDEX site_feedback_rate ON site_feedback(ip_hash, created_at DESC);

      -- An analysis is unique by (repo_id, sha, engine_version). Regeneration updates it in place.
      CREATE TABLE repo_feedback (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        analysis_id uuid REFERENCES repo_analyses(id) ON DELETE CASCADE,
        answer_id uuid UNIQUE REFERENCES repo_answers(event_id) ON DELETE CASCADE,
        event_id uuid UNIQUE REFERENCES generation_events(id) ON DELETE CASCADE,
        user_id uuid REFERENCES users(id) ON DELETE CASCADE,
        guest_id uuid,
        rating smallint NOT NULL CHECK (rating IN (-1, 1)),
        tags text[] NOT NULL DEFAULT '{}', comment text,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK (num_nonnulls(user_id, guest_id) = 1),
        CHECK (num_nonnulls(analysis_id, answer_id, event_id) = 1),
        CHECK (answer_id IS NULL OR user_id IS NOT NULL),
        CHECK (event_id IS NULL OR guest_id IS NOT NULL),
        UNIQUE (analysis_id, user_id), UNIQUE (analysis_id, guest_id)
      );
    `,
  },
  {
    id: "017_repo_unavailable",
    sql: `
      -- Set when GitHub says a repository is private or gone: its saved map is then not shown anywhere.
      ALTER TABLE repos ADD COLUMN unavailable_at timestamptz;
    `,
  },
  {
    id: "018_audit_and_imports",
    sql: `
      -- Important actions: sign-ins, password resets, deleted accounts, admin visits. "who" is a code made from the
      -- email, which can be compared but not read back. Rows are deleted after 90 days.
      CREATE TABLE audit_log (
        id       bigserial PRIMARY KEY,
        at       timestamptz NOT NULL DEFAULT now(),
        action   text NOT NULL,
        user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
        who      text,
        ip       text,
        detail   text
      );
      CREATE INDEX audit_log_at ON audit_log (at);
      CREATE INDEX audit_log_user ON audit_log (user_id);

      -- Which guest chat a conversation was saved from, so saving the same one twice makes one conversation.
      ALTER TABLE conversations ADD COLUMN import_key text;
      CREATE UNIQUE INDEX conversations_import ON conversations (user_id, import_key) WHERE deleted_at IS NULL;

      -- Errors saved before this held the AI provider's own words or our internal addresses.
      UPDATE versions SET error = 'The design couldn''t be made.' WHERE error ~* 'openai|gemini|api key|https?://|ECONN|timed out after';
      UPDATE diagrams SET error = 'The diagram couldn''t be drawn.' WHERE error ~* 'openai|gemini|api key|https?://|ECONN|timed out after';
    `,
  },
  {
    id: "019_daily_maps",
    sql: `
      -- The morning run over the repositories we keep mapped ourselves (lib/repo/daily.ts): one row per repository and day.
      CREATE TABLE daily_maps (
        day      date NOT NULL,
        repo     text NOT NULL,
        outcome  text NOT NULL CHECK (outcome IN ('started', 'up_to_date', 'failed')),
        job_id   uuid,
        note     text,
        at       timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (day, repo)
      );
    `,
  },
];
