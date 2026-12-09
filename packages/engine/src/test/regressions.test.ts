import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { importQuiz, resolveQuiz, type Session } from "@quizroom/schema";
import { reduce } from "../reduce.js";

const fixture = JSON.parse(
  readFileSync(new URL("../../../schema/fixtures/valid/example.json", import.meta.url), "utf8"),
);
const exampleQuiz = () => resolveQuiz(importQuiz(JSON.stringify(fixture)));

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: "s1", roomCode: "ABC234", phase: "lobby", quiz: exampleQuiz(), players: {},
    currentRoundIndex: -1, currentQuestionIndex: -1, questionRun: null, ledger: [],
    createdAt: 0, startedAt: null, finishedAt: null, revision: 0,
    tieBreakEligiblePlayerIds: null, pauseStartedAt: null, ...overrides,
  };
}

const run = (state: Session, command: Parameters<typeof reduce>[1], at: number): Session =>
  reduce(state, command, at, () => 0).session;

function withPlayers(state: Session): Session {
  state = run(state, { type: "player.join", playerId: "p1", displayName: "One" }, 1);
  return run(state, { type: "player.join", playerId: "p2", displayName: "Two" }, 2);
}

const roundRobinOnly = () => {
  const quiz = exampleQuiz();
  quiz.rounds = [quiz.rounds[1]!];
  return session({ quiz });
};

describe("regressions", () => {
  it("rejects an array answer to a numeric question instead of throwing", () => {
    const state = run(withPlayers(roundRobinOnly()), { type: "game.start" }, 10);
    const result = reduce(state, { type: "answer.submit", playerId: "p1", answer: ["1", "2"] }, 1000, () => 0);
    expect(result.effects).toContainEqual({
      type: "protocolError", playerId: "p1", code: "INVALID_ANSWER", message: expect.any(String),
    });
    expect(result.session.questionRun?.attempts.p1).toBeUndefined();
  });

  it("measures round-robin elapsed time from the start of the turn", () => {
    let state = run(withPlayers(roundRobinOnly()), { type: "game.start" }, 10);
    state = run(state, { type: "turn.pass", playerId: "p1", targetPlayerId: "p2" }, 5000);
    state = run(state, { type: "answer.submit", playerId: "p2", answer: "299792" }, 7000);
    expect(state.questionRun?.attempts.p2?.elapsedMs).toBe(2000);
  });

  it("does not count paused time as elapsed time", () => {
    let state = run(withPlayers(session()), { type: "game.start" }, 10);
    state = run(state, { type: "game.pause" }, 1000);
    state = run(state, { type: "game.resume" }, 6000);
    state = run(state, { type: "answer.submit", playerId: "p1", answer: ["b"] }, 7000);
    expect(state.questionRun?.attempts.p1?.elapsedMs).toBe(1990);
  });

  it("never reveals a hint index beyond the authored hints", () => {
    let state = run(withPlayers(session()), { type: "game.start" }, 10);
    state = run(state, { type: "hint.vote", playerId: "p1", hintIndex: 0 }, 11);
    state = run(state, { type: "hint.vote", playerId: "p2", hintIndex: 0 }, 12);
    expect(state.questionRun?.revealedHintIndexes).toEqual([0]);
    state = run(state, { type: "hint.vote", playerId: "p1", hintIndex: 1 }, 13);
    state = run(state, { type: "hint.vote", playerId: "p2", hintIndex: 1 }, 14);
    state = run(state, { type: "hint.forceReveal", hintIndex: 1 }, 15);
    expect(state.questionRun?.revealedHintIndexes).toEqual([0]);
  });

  it("does not let a kicked player rejoin the lobby", () => {
    let state = withPlayers(session());
    state = run(state, { type: "player.kick", playerId: "p2" }, 5);
    state = run(state, { type: "player.join", playerId: "p2", displayName: "Two" }, 6);
    expect(state.players.p2?.connected).toBe(false);
  });
});
