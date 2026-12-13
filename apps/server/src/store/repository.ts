import type { Attempt, LedgerEntry, Quiz, ResolvedQuiz, Session } from "@quizroom/schema";
import { leaderboard } from "@quizroom/engine";
import { randomUUID } from "node:crypto";

export interface QuizRecord {
  id: string;
  hostId: string;
  title: string;
  schemaVersion: number;
  definition: Quiz;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionRecord {
  id: string;
  quizId: string | null;
  hostId: string;
  roomCode: string;
  quizSnapshot: ResolvedQuiz;
  status: string;
  startedAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
}

export interface SessionPlayerRecord {
  playerId: string;
  name: string;
  joinedAt: Date;
  finalScore: number;
  finalRank: number | null;
}

export interface SessionHistoryRecord extends SessionRecord {
  players: SessionPlayerRecord[];
  attempts: Array<Attempt & { roundId: string; questionId: string }>;
  ledger: LedgerEntry[];
}

export interface AdminSessionSummary {
  id: string;
  roomCode: string;
  title: string;
  status: string;
  startedAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
}

export interface AdminRepositorySummary {
  hostCount: number;
  quizCount: number;
  sessionCount: number;
  recentSessions: AdminSessionSummary[];
}

export interface ServerRepository {
  createHost(id: string, tokenHash: string): Promise<void>;
  findHostByTokenHash(tokenHash: string): Promise<string | undefined>;
  createQuiz(hostId: string, definition: Quiz): Promise<QuizRecord>;
  listQuizzes(hostId: string): Promise<QuizRecord[]>;
  getQuiz(hostId: string, quizId: string): Promise<QuizRecord | undefined>;
  updateQuiz(hostId: string, quizId: string, definition: Quiz): Promise<QuizRecord | undefined>;
  deleteQuiz(hostId: string, quizId: string): Promise<boolean>;
  createSession(record: SessionRecord): Promise<void>;
  hasSessionRoomCode(roomCode: string): Promise<boolean>;
  persistSessionState(session: Session): Promise<void>;
  updateSessionMetadata(sessionId: string, metadata: Pick<SessionRecord, "status" | "startedAt" | "endedAt">): Promise<void>;
  listSessions(hostId: string): Promise<SessionRecord[]>;
  getSession(hostId: string, sessionId: string): Promise<SessionRecord | undefined>;
  getSessionHistory(hostId: string, sessionId: string): Promise<SessionHistoryRecord | undefined>;
  getAdminSummary(): Promise<AdminRepositorySummary>;
  close(): Promise<void>;
}

export class MemoryServerRepository implements ServerRepository {
  readonly hosts = new Map<string, string>();
  readonly quizzes = new Map<string, QuizRecord>();
  readonly sessions = new Map<string, SessionRecord>();
  readonly sessionHistory = new Map<string, SessionHistoryRecord>();

  async createHost(id: string, tokenHash: string) {
    this.hosts.set(tokenHash, id);
  }

  async findHostByTokenHash(tokenHash: string) {
    return this.hosts.get(tokenHash);
  }

  async createQuiz(hostId: string, definition: Quiz) {
    const now = new Date();
    const record: QuizRecord = {
      id: randomUUID(), hostId, title: definition.title,
      schemaVersion: definition.schemaVersion, definition: structuredClone(definition),
      createdAt: now, updatedAt: now,
    };
    this.quizzes.set(record.id, record);
    return record;
  }

  async listQuizzes(hostId: string) {
    return [...this.quizzes.values()].filter((quiz) => quiz.hostId === hostId);
  }

  async getQuiz(hostId: string, quizId: string) {
    const quiz = this.quizzes.get(quizId);
    return quiz?.hostId === hostId ? quiz : undefined;
  }

  async updateQuiz(hostId: string, quizId: string, definition: Quiz) {
    const existing = await this.getQuiz(hostId, quizId);
    if (!existing) return undefined;
    const record = { ...existing, title: definition.title, schemaVersion: definition.schemaVersion, definition: structuredClone(definition), updatedAt: new Date() };
    this.quizzes.set(quizId, record);
    return record;
  }

  async deleteQuiz(hostId: string, quizId: string) {
    if (!(await this.getQuiz(hostId, quizId))) return false;
    return this.quizzes.delete(quizId);
  }

  async createSession(record: SessionRecord) {
    this.sessions.set(record.id, structuredClone(record));
  }

  async hasSessionRoomCode(roomCode: string) {
    return [...this.sessions.values()].some((session) => session.roomCode === roomCode);
  }

  async persistSessionState(session: Session) {
    const record = this.sessions.get(session.id);
    if (!record) return;
    const totals = new Map<string, number>();
    for (const entry of session.ledger) {
      if (!entry.voided) totals.set(entry.playerId, (totals.get(entry.playerId) ?? 0) + entry.points);
    }
    const eligibleIds = Object.keys(session.players).filter((id) => !session.kickedPlayerIds?.includes(id));
    const rankByPlayer = new Map(leaderboard(session.ledger, eligibleIds).map((row) => [row.playerId, row.rank]));
    const history: SessionHistoryRecord = {
      ...record,
      status: session.phase,
      startedAt: session.startedAt === null ? null : new Date(session.startedAt),
      endedAt: session.finishedAt === null ? null : new Date(session.finishedAt),
      players: Object.values(session.players).map((player) => ({
        playerId: player.id,
        name: player.displayName,
        joinedAt: new Date(player.joinedAt),
        finalScore: totals.get(player.id) ?? 0,
        finalRank: session.phase === "ended" ? rankByPlayer.get(player.id) ?? null : null,
      })),
      attempts: structuredClone(session.answerHistory ?? []),
      ledger: structuredClone(session.ledger),
    };
    this.sessions.set(session.id, { ...record, status: history.status, startedAt: history.startedAt, endedAt: history.endedAt });
    this.sessionHistory.set(session.id, history);
  }

  async updateSessionMetadata(sessionId: string, metadata: Pick<SessionRecord, "status" | "startedAt" | "endedAt">) {
    const session = this.sessions.get(sessionId);
    if (session) this.sessions.set(sessionId, { ...session, ...structuredClone(metadata) });
  }

  async listSessions(hostId: string) {
    return [...this.sessions.values()].filter((session) => session.hostId === hostId);
  }

  async getSession(hostId: string, sessionId: string) {
    const session = this.sessions.get(sessionId);
    return session?.hostId === hostId ? session : undefined;
  }

  async getSessionHistory(hostId: string, sessionId: string) {
    const session = await this.getSession(hostId, sessionId);
    if (!session) return undefined;
    return structuredClone(this.sessionHistory.get(sessionId) ?? {
      ...session, players: [], attempts: [], ledger: [],
    });
  }

  async getAdminSummary(): Promise<AdminRepositorySummary> {
    const sessions = [...this.sessions.values()]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 20);
    return {
      hostCount: this.hosts.size,
      quizCount: this.quizzes.size,
      sessionCount: this.sessions.size,
      recentSessions: sessions.map((session) => ({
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

  async close() {}
}
