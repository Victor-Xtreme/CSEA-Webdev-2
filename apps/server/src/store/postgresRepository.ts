import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Quiz } from "@quizroom/schema";
import * as schema from "../db/schema.js";
import type { DatabaseConnection } from "../db/client.js";
import type { QuizRecord, ServerRepository, SessionRecord } from "./repository.js";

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

  close() {
    return this.connection.close();
  }
}
