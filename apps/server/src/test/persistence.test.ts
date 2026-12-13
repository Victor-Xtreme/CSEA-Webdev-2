import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { resolveQuiz, type Quiz, type Session } from "@quizroom/schema";
import { reduce, type Command } from "@quizroom/engine";
import { eq } from "drizzle-orm";
import { openDatabase, type DatabaseConnection } from "../db/client.js";
import * as schema from "../db/schema.js";
import { PostgresRepository } from "../store/postgresRepository.js";
import { MemoryServerRepository, type ServerRepository } from "../store/repository.js";
import { testSession } from "./helpers.js";

const quizDefinition: Quiz = {
  schemaVersion: 1,
  title: "Frozen phase-six quiz",
  defaults: { scoring: { correct: 10, incorrect: -2, noAnswer: 0 } },
  rounds: [{
    id: "round-1",
    title: "Persistence round",
    segment: "everyone",
    closeWhenAllAnswered: true,
    revealAnswers: "immediate",
    questions: [
      { id: "judged", type: "text", prompt: { text: "Name the first element" }, accepted: ["hydrogen"], judge: "host" },
      { id: "voided", type: "trueFalse", prompt: { text: "Water contains hydrogen" }, correct: true },
    ],
  }],
};

async function playAndPersist(repository: ServerRepository, hostId: string) {
  await repository.createHost(hostId);
  const savedQuiz = await repository.createQuiz(hostId, quizDefinition);
  const id = randomUUID();
  let session: Session = testSession({
    id,
    hostId,
    roomName: `phase-six-${id.slice(0, 8)}`,
    roomCode: randomUUID(),
    phase: "lobby",
    quiz: resolveQuiz(savedQuiz.definition),
    players: {},
    currentRoundIndex: -1,
    currentQuestionIndex: -1,
    questionRun: null,
    ledger: [],
    createdAt: 1,
    startedAt: null,
    finishedAt: null,
    revision: 0,
  });
  await repository.createSession({
    id: session.id,
    quizId: savedQuiz.id,
    hostId,
    roomCode: session.roomCode,
    roomName: session.roomName,
    quizSnapshot: structuredClone(session.quiz),
    status: session.phase,
    startedAt: null,
    endedAt: null,
    createdAt: new Date(session.createdAt),
  });

  async function dispatch(command: Command, at: number) {
    session = reduce(session, command, at, () => 0).session;
    await repository.persistSessionState(session);
  }

  await dispatch({ type: "player.join", playerId: "player-1", displayName: "Ada" }, 2);
  await dispatch({ type: "player.join", playerId: "player-2", displayName: "Grace" }, 3);
  await dispatch({ type: "game.start" }, 10);
  await dispatch({ type: "answer.submit", questionId: "judged", playerId: "player-1", answer: "hydrogen" }, 100);
  await dispatch({ type: "answer.submit", questionId: "judged", playerId: "player-2", answer: "helium" }, 101);
  await dispatch({ type: "judge.decide", questionId: "judged", playerId: "player-1", correct: true }, 102);
  await dispatch({ type: "judge.decide", questionId: "judged", playerId: "player-2", correct: false }, 103);
  await dispatch({ type: "question.next" }, 104);
  await dispatch({ type: "answer.submit", questionId: "voided", playerId: "player-1", answer: true }, 200);
  await dispatch({ type: "answer.submit", questionId: "voided", playerId: "player-2", answer: false }, 201);
  await dispatch({ type: "question.void", questionId: "voided" }, 202);
  await dispatch({ type: "game.end" }, 203);

  const editedQuiz: Quiz = {
    ...quizDefinition,
    title: "Edited after the game",
    rounds: [{
      ...quizDefinition.rounds[0]!,
      questions: [
        { ...quizDefinition.rounds[0]!.questions[0]!, prompt: { text: "Changed prompt" } },
        quizDefinition.rounds[0]!.questions[1]!,
      ],
    }],
  };
  await repository.updateQuiz(hostId, savedQuiz.id, editedQuiz);
  return { sessionId: session.id, quizId: savedQuiz.id };
}

function expectCompleteHistory(history: Awaited<ReturnType<ServerRepository["getSessionHistory"]>>) {
  expect(history).toBeDefined();
  expect(history).toMatchObject({
    status: "ended",
    players: [
      { playerId: "player-1", name: "Ada", finalScore: 10, finalRank: 1 },
      { playerId: "player-2", name: "Grace", finalScore: -2, finalRank: 2 },
    ],
  });
  expect(history!.quizSnapshot.title).toBe("Frozen phase-six quiz");
  expect(history!.quizSnapshot.rounds[0]?.questions[0]?.prompt.text).toBe("Name the first element");
  expect(history!.attempts.map(({ questionId, playerId, result }) => [questionId, playerId, result])).toEqual([
    ["judged", "player-1", "correct"],
    ["judged", "player-2", "incorrect"],
    ["voided", "player-1", "correct"],
    ["voided", "player-2", "incorrect"],
  ]);
  const voidedQuestionLedger = history!.ledger.filter((entry) => entry.questionId === "voided");
  expect(voidedQuestionLedger.some((entry) => entry.kind === "award" && entry.voided)).toBe(true);
  expect(voidedQuestionLedger).toContainEqual(expect.objectContaining({
    kind: "void",
    createdBy: "host",
    voided: false,
    reason: "Question voided by host",
  }));
}

describe("session persistence boundary", () => {
  it("reconstructs a completed game and preserves its quiz snapshot", async () => {
    const repository = new MemoryServerRepository();
    const hostId = `memory-${randomUUID()}`;
    const { sessionId } = await playAndPersist(repository, hostId);
    expectCompleteHistory(await repository.getSessionHistory(hostId, sessionId));
  });
});

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
describe.skipIf(!testDatabaseUrl)("PostgreSQL session persistence boundary", () => {
  let connection: DatabaseConnection | undefined;
  let repository: PostgresRepository | undefined;
  let hostId: string | undefined;

  afterEach(async () => {
    if (connection && hostId)
      await connection.db.delete(schema.hosts).where(eq(schema.hosts.id, hostId));
    await repository?.close();
    connection = undefined;
    repository = undefined;
    hostId = undefined;
  });

  it("persists a full game, host verdicts, voids, final scores, and the frozen quiz", async () => {
    connection = openDatabase(testDatabaseUrl!);
    repository = new PostgresRepository(connection);
    hostId = `phase6-${randomUUID()}`;
    const { sessionId } = await playAndPersist(repository, hostId);
    expectCompleteHistory(await repository.getSessionHistory(hostId, sessionId));
  });
});
