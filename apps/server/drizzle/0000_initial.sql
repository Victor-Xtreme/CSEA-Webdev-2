CREATE TABLE IF NOT EXISTS "hosts" (
  "id" uuid PRIMARY KEY NOT NULL,
  "token_hash" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hosts_token_hash_uq" ON "hosts" USING btree ("token_hash");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "quizzes" (
  "id" uuid PRIMARY KEY NOT NULL,
  "host_id" uuid NOT NULL REFERENCES "hosts"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "schema_version" integer NOT NULL,
  "definition" jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "quizzes_host_id_idx" ON "quizzes" USING btree ("host_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "sessions" (
  "id" uuid PRIMARY KEY NOT NULL,
  "quiz_id" uuid REFERENCES "quizzes"("id") ON DELETE SET NULL,
  "host_id" uuid NOT NULL REFERENCES "hosts"("id") ON DELETE CASCADE,
  "room_code" text NOT NULL,
  "quiz_snapshot" jsonb NOT NULL,
  "status" text NOT NULL,
  "started_at" timestamptz,
  "ended_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sessions_room_code_uq" ON "sessions" USING btree ("room_code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_host_id_idx" ON "sessions" USING btree ("host_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "session_players" (
  "id" uuid PRIMARY KEY NOT NULL,
  "session_id" uuid NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE,
  "player_id" text NOT NULL,
  "name" text NOT NULL,
  "joined_at" timestamptz NOT NULL,
  "final_score" real,
  "final_rank" integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "session_players_player_uq" ON "session_players" USING btree ("session_id", "player_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "attempts" (
  "id" text PRIMARY KEY NOT NULL,
  "session_id" uuid NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE,
  "player_id" text NOT NULL,
  "question_id" text NOT NULL,
  "answer" jsonb NOT NULL,
  "elapsed_ms" integer NOT NULL,
  "pass_depth" integer DEFAULT 0 NOT NULL,
  "verdict" text NOT NULL,
  "received_at" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "attempts_session_question_idx" ON "attempts" USING btree ("session_id", "question_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "ledger_entries" (
  "id" text PRIMARY KEY NOT NULL,
  "session_id" uuid NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE,
  "player_id" text NOT NULL,
  "question_id" text,
  "attempt_id" text REFERENCES "attempts"("id") ON DELETE SET NULL,
  "kind" text NOT NULL,
  "points" real NOT NULL,
  "reason" text,
  "voided" boolean DEFAULT false NOT NULL,
  "at" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ledger_entries_session_player_idx" ON "ledger_entries" USING btree ("session_id", "player_id");
--> statement-breakpoint
