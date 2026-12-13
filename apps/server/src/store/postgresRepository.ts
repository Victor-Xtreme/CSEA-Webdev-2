import { randomUUID } from "node:crypto";
import { and, count, desc, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Quiz } from "@quizroom/schema";
import type { Session } from "@quizroom/schema";
import { leaderboard } from "@quizroom/engine";
import * as schema from "../db/schema.js";
import type { DatabaseConnection } from "../db/client.js";
import type { AdminRepositorySummary, QuizRecord, ServerRepository, SessionRecord, SessionHistoryRecord } from "./repository.js";

export class PostgresRepository implements ServerRepository {
  constructor(private readonly connection: DatabaseConnection) {}

  private get db(): PostgresJsDatabase<typeof schema> {
    return this.connection.db;
  }

  async createHost(id: string, tokenHash: string) {
    await this.db.insert(schema.hosts).values({ id, tokenHash });
  }

  async findHostByTokenHash(tokenHash: string) {
    const [row] = await this.db
      .select({ id: schema.hosts.id })
      .from(schema.hosts)
      .where(eq(schema.hosts.tokenHash, tokenHash))
      .limit(1);
    return row?.id;
  }

  async createQuiz(hostId: string, definition: Quiz): Promise<QuizRecord> {
    const now = new Date();
    const [row] = await this.db.insert(schema.quizzes).values({
      id: randomUUID(),
      hostId,
      title: definition.title,
      schemaVersion: definition.schemaVersion,
      definition,
      createdAt: now,
      updatedAt: now,
    }).returning();
    if (!row) throw new Error("Quiz insert returned no row");
    return row;
  }

  async listQuizzes(hostId: string): Promise<QuizRecord[]> {
    return this.db.select().from(schema.quizzes)
      .where(eq(schema.quizzes.hostId, hostId))
      .orderBy(desc(schema.quizzes.updatedAt));
  }

  async getQuiz(hostId: string, quizId: string): Promise<QuizRecord | undefined> {
    const [row] = await this.db.select().from(schema.quizzes)
      .where(and(eq(schema.quizzes.hostId, hostId), eq(schema.quizzes.id, quizId)))
      .limit(1);
    return row;
  }

  async updateQuiz(hostId: string, quizId: string, definition: Quiz): Promise<QuizRecord | undefined> {
    const [row] = await this.db.update(schema.quizzes).set({
      title: definition.title,
      schemaVersion: definition.schemaVersion,
      definition,
      updatedAt: new Date(),
    }).where(and(eq(schema.quizzes.hostId, hostId), eq(schema.quizzes.id, quizId))).returning();
    return row;
  }

  async deleteQuiz(hostId: string, quizId: string): Promise<boolean> {
    const rows = await this.db.delete(schema.quizzes)
      .where(and(eq(schema.quizzes.hostId, hostId), eq(schema.quizzes.id, quizId)))
      .returning({ id: schema.quizzes.id });
    return rows.length > 0;
  }

  async createSession(record: SessionRecord) {
    await this.db.insert(schema.sessions).values(record);
  }

  async hasSessionRoomCode(roomCode: string) {
    const [row] = await this.db.select({ id: schema.sessions.id }).from(schema.sessions)
      .where(eq(schema.sessions.roomCode, roomCode)).limit(1);
    return row !== undefined;
  }

  async persistSessionState(session: Session) {
    const totals = new Map<string, number>();
    for (const entry of session.ledger) {
      if (!entry.voided) totals.set(entry.playerId, (totals.get(entry.playerId) ?? 0) + entry.points);
    }
    const eligibleIds = Object.keys(session.players).filter((id) => !session.kickedPlayerIds?.includes(id));
    const rankByPlayer = new Map(leaderboard(session.ledger, eligibleIds).map((row) => [row.playerId, row.rank]));

    await this.db.transaction(async (tx) => {
      await tx.update(schema.sessions).set({
        status: session.phase,
        startedAt: session.startedAt === null ? null : new Date(session.startedAt),
        endedAt: session.finishedAt === null ? null : new Date(session.finishedAt),
      }).where(eq(schema.sessions.id, session.id));

      const players = Object.values(session.players).map((player) => ({
        id: randomUUID(),
        sessionId: session.id,
        playerId: player.id,
        name: player.displayName,
        joinedAt: new Date(player.joinedAt),
        finalScore: totals.get(player.id) ?? 0,
        finalRank: session.phase === "ended" ? rankByPlayer.get(player.id) ?? null : null,
      }));
      if (players.length) await tx.insert(schema.sessionPlayers).values(players).onConflictDoUpdate({
        target: [schema.sessionPlayers.sessionId, schema.sessionPlayers.playerId],
        set: {
          name: sql`excluded.name`,
          joinedAt: sql`excluded.joined_at`,
          finalScore: sql`excluded.final_score`,
          finalRank: sql`excluded.final_rank`,
        },
      });

      const attempts = (session.answerHistory ?? []).map((attempt) => ({
        id: `${attempt.questionId}:${attempt.playerId}:${attempt.submittedAt}`,
        sessionId: session.id,
        playerId: attempt.playerId,
        questionId: attempt.questionId,
        answer: attempt.answer,
        elapsedMs: attempt.elapsedMs,
        passDepth: attempt.passDepth ?? 0,
        verdict: attempt.result,
        receivedAt: new Date(attempt.submittedAt),
      }));
      if (attempts.length) await tx.insert(schema.attempts).values(attempts).onConflictDoUpdate({
        target: schema.attempts.id,
        set: {
          answer: sql`excluded.answer`,
          verdict: sql`excluded.verdict`,
          elapsedMs: sql`excluded.elapsed_ms`,
        },
      });

      const ledger = session.ledger.map((entry) => ({
        id: entry.id,
        sessionId: session.id,
        playerId: entry.playerId,
        questionId: entry.questionId,
        attemptId: entry.attemptId ?? null,
        kind: entry.kind,
        points: entry.points,
        reason: entry.reason ?? null,
        voided: entry.voided,
        at: new Date(entry.createdAt),
      }));
      if (ledger.length) await tx.insert(schema.ledgerEntries).values(ledger).onConflictDoUpdate({
        target: schema.ledgerEntries.id,
        set: {
          voided: sql`excluded.voided`,
          points: sql`excluded.points`,
          reason: sql`excluded.reason`,
        },
      });
    });
  }

  async updateSessionMetadata(sessionId: string, metadata: Pick<SessionRecord, "status" | "startedAt" | "endedAt">) {
    await this.db.update(schema.sessions).set(metadata).where(eq(schema.sessions.id, sessionId));
  }

  async listSessions(hostId: string): Promise<SessionRecord[]> {
    return this.db.select().from(schema.sessions)
      .where(eq(schema.sessions.hostId, hostId))
      .orderBy(desc(schema.sessions.createdAt));
  }

  async getSession(hostId: string, sessionId: string): Promise<SessionRecord | undefined> {
    const [row] = await this.db.select().from(schema.sessions)
      .where(and(eq(schema.sessions.hostId, hostId), eq(schema.sessions.id, sessionId)))
      .limit(1);
    return row;
  }

  async getSessionHistory(hostId: string, sessionId: string): Promise<SessionHistoryRecord | undefined> {
    const session = await this.getSession(hostId, sessionId);
    if (!session) return undefined;
    const [players, attempts, ledger] = await Promise.all([
      this.db.select().from(schema.sessionPlayers).where(eq(schema.sessionPlayers.sessionId, sessionId)),
      this.db.select().from(schema.attempts).where(eq(schema.attempts.sessionId, sessionId)),
      this.db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.sessionId, sessionId)),
    ]);
    const ledgerRows = ledger.map((entry) => ({
      id: entry.id,
      playerId: entry.playerId,
      questionId: entry.questionId,
      ...(entry.attemptId ? { attemptId: entry.attemptId } : {}),
      kind: entry.kind,
      points: entry.points,
      ...(entry.reason ? { reason: entry.reason } : {}),
      createdAt: entry.at.getTime(),
      createdBy: entry.kind === "adjustment" ? "host" as const : "engine" as const,
      voided: entry.voided,
    }));
    return {
      ...session,
      players: players.map((player) => ({
        playerId: player.playerId,
        name: player.name,
        joinedAt: player.joinedAt,
        finalScore: player.finalScore ?? 0,
        finalRank: player.finalRank,
      })),
      attempts: attempts.map((attempt) => ({
        playerId: attempt.playerId,
        submittedAt: attempt.receivedAt.getTime(),
        answer: attempt.answer,
        result: attempt.verdict as "correct" | "incorrect" | "pending",
        elapsedMs: attempt.elapsedMs,
        passDepth: attempt.passDepth,
        points: ledgerRows.filter((entry) => entry.attemptId === attempt.id && !entry.voided).reduce((sum, entry) => sum + entry.points, 0),
        roundId: session.quizSnapshot.rounds.find((round) => round.questions.some((question) => question.id === attempt.questionId))?.id ?? "",
        questionId: attempt.questionId,
      })),
      ledger: ledgerRows,
    };
  }

  async getAdminSummary(): Promise<AdminRepositorySummary> {
    const [hosts] = await this.db.select({ value: count() }).from(schema.hosts);
    const [quizzes] = await this.db.select({ value: count() }).from(schema.quizzes);
    const [sessions] = await this.db.select({ value: count() }).from(schema.sessions);
    const recent = await this.db.select({
      id: schema.sessions.id,
      roomCode: schema.sessions.roomCode,
      quizSnapshot: schema.sessions.quizSnapshot,
      status: schema.sessions.status,
      startedAt: schema.sessions.startedAt,
      endedAt: schema.sessions.endedAt,
      createdAt: schema.sessions.createdAt,
    }).from(schema.sessions).orderBy(desc(schema.sessions.createdAt)).limit(20);

    return {
      hostCount: hosts?.value ?? 0,
      quizCount: quizzes?.value ?? 0,
      sessionCount: sessions?.value ?? 0,
      recentSessions: recent.map((session) => ({
        id: session.id,
        roomCode: session.roomCode,
        title: session.quizSnapshot.title,
        status: session.status,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        createdAt: session.createdAt,
      })),
    };
  }

  close() {
    return this.connection.close();
  }
}
