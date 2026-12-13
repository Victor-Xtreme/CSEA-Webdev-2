import { resolveQuiz, type Session } from "@quizroom/schema";

export function testSession(overrides: Partial<Session> = {}): Session {
  return {
    id: "session-1",
    roomCode: "ABC234",
    hostId: "test-host",
    roomName: "test-room",
    phase: "lobby",
    quiz: resolveQuiz({
      schemaVersion: 1,
      title: "Test quiz",
      showLeaderboard: true,
      rounds: [
        {
          id: "round-1",
          title: "Round one",
          segment: "everyone",
          closeWhenAllAnswered: true,
          questions: [
            {
              id: "question-1",
              type: "trueFalse",
              prompt: { text: "Is this a test?" },
              correct: true,
            },
          ],
        },
      ],
    }),
    players: {},
    currentRoundIndex: -1,
    currentQuestionIndex: -1,
    questionRun: null,
    ledger: [],
    createdAt: 0,
    startedAt: null,
    finishedAt: null,
    revision: 0,
    tieBreakEligiblePlayerIds: null,
    ...overrides,
  };
}

export function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
