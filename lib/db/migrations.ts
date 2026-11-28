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
];
