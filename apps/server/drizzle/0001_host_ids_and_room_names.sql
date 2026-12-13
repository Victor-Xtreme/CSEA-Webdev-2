ALTER TABLE "quizzes" DROP CONSTRAINT "quizzes_host_id_fkey";
--> statement-breakpoint
ALTER TABLE "sessions" DROP CONSTRAINT "sessions_host_id_fkey";
--> statement-breakpoint
DROP INDEX "hosts_token_hash_uq";
--> statement-breakpoint
ALTER TABLE "hosts" ALTER COLUMN "id" SET DATA TYPE text USING "id"::text;
--> statement-breakpoint
ALTER TABLE "quizzes" ALTER COLUMN "host_id" SET DATA TYPE text USING "host_id"::text;
--> statement-breakpoint
ALTER TABLE "sessions" ALTER COLUMN "host_id" SET DATA TYPE text USING "host_id"::text;
--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_host_id_hosts_id_fk" FOREIGN KEY ("host_id") REFERENCES "hosts"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_host_id_hosts_id_fk" FOREIGN KEY ("host_id") REFERENCES "hosts"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "room_name" text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE "sessions" SET "room_name" = "room_code";
--> statement-breakpoint
ALTER TABLE "sessions" ALTER COLUMN "room_name" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "hosts" DROP COLUMN "token_hash";
