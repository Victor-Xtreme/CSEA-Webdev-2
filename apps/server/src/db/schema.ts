import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Attempt, LedgerEntry, Quiz, ResolvedQuiz } from "@quizroom/schema";

export const hosts = pgTable(
  "hosts",
  {
    id: text("id").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const quizzes = pgTable(
  "quizzes",
  {
    id: uuid("id").primaryKey(),
    hostId: text("host_id").notNull().references(() => hosts.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    definition: jsonb("definition").$type<Quiz>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("quizzes_host_id_idx").on(table.hostId)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey(),
    quizId: uuid("quiz_id").references(() => quizzes.id, { onDelete: "set null" }),
    hostId: text("host_id").notNull().references(() => hosts.id, { onDelete: "cascade" }),
    roomCode: text("room_code").notNull(),
    roomName: text("room_name").notNull(),
    quizSnapshot: jsonb("quiz_snapshot").$type<ResolvedQuiz>().notNull(),
    status: text("status").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sessions_room_code_uq").on(table.roomCode),
    index("sessions_host_id_idx").on(table.hostId),
  ],
);

export const sessionPlayers = pgTable(
  "session_players",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    playerId: text("player_id").notNull(),
    name: text("name").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull(),
    finalScore: real("final_score"),
    finalRank: integer("final_rank"),
  },
  (table) => [uniqueIndex("session_players_player_uq").on(table.sessionId, table.playerId)],
);

export const attempts = pgTable(
  "attempts",
  {
    id: text("id").primaryKey(),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    playerId: text("player_id").notNull(),
    questionId: text("question_id").notNull(),
    answer: jsonb("answer").$type<Attempt["answer"]>().notNull(),
    elapsedMs: integer("elapsed_ms").notNull(),
    passDepth: integer("pass_depth").notNull().default(0),
    verdict: text("verdict").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("attempts_session_question_idx").on(table.sessionId, table.questionId)],
);

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: text("id").primaryKey(),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    playerId: text("player_id").notNull(),
    questionId: text("question_id"),
    attemptId: text("attempt_id").references(() => attempts.id, { onDelete: "set null" }),
    kind: text("kind").$type<LedgerEntry["kind"]>().notNull(),
    points: real("points").notNull(),
    reason: text("reason"),
    createdBy: text("created_by").$type<LedgerEntry["createdBy"]>().notNull().default("engine"),
    voided: boolean("voided").notNull().default(false),
    at: timestamp("at", { withTimezone: true }).notNull(),
  },
  (table) => [index("ledger_entries_session_player_idx").on(table.sessionId, table.playerId)],
);
