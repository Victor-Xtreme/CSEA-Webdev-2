import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { importQuiz, resolveQuiz, type Session } from "@quizroom/schema";
import { reduce } from "../reduce.js";
import { IMAGE_PREPARE_MS } from "../phases.js";
import type { Command } from "../command.js";
import { project, projectPublic, projectReveal } from "../project.js";
import { createSeededRandom, optionOrder } from "../shuffle.js";
import { leaderboard } from "../scoring/leaderboard.js";
import { HostViewSchema } from "@quizroom/schema";
import { FakeClock } from "./helpers/fakeClock.js";

const fixture = JSON.parse(
  readFileSync(
    new URL("../../../schema/fixtures/valid/example.json", import.meta.url),
    "utf8",
  ),
);
const exampleQuiz = () => resolveQuiz(importQuiz(JSON.stringify(fixture)));

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: "s1",
    roomCode: "ABC234",
    hostId: "test-host",
    roomName: "test-room",
    phase: "lobby",
    quiz: exampleQuiz(),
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
    pauseStartedAt: null,
    ...overrides,
  };
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** Tests omit `questionId`; it defaults to the question currently in play, or can be given to test a stale message. */
type TestCommand = DistributiveOmit<Command, "questionId"> & { questionId?: string };

function run(
  state: Session,
  command: TestCommand,
  at: number,
  random = () => 0,
): Session {
  const questionId = command.questionId ?? state.questionRun?.questionId ?? "none";
  return reduce(state, { ...command, questionId } as Command, at, random).session;
}

function withPlayers(state: Session, now = 1): Session {
  state = run(
    state,
    { type: "player.join", playerId: "p1", displayName: "One" },
    now,
  );
  return run(
    state,
    { type: "player.join", playerId: "p2", displayName: "Two" },
    now + 1,
  );
}

describe("pure game engine scenarios", () => {
  it("runs everyone answers through reveal and round-robin completion", () => {
    let state = withPlayers(session());
    state = run(state, { type: "game.start" }, 10);
    expect(state.questionRun?.questionId).toBe("q1");
    state = run(
      state,
      { type: "answer.submit", playerId: "p1", answer: ["b"] },
      1000,
    );
    state = run(
      state,
      { type: "answer.submit", playerId: "p2", answer: ["a"] },
      2000,
    );
    expect(state.questionRun?.phase).toBe("revealed");
    expect(state.ledger.map((entry) => entry.points)).toEqual([10, 0]);
    state = run(state, { type: "question.next" }, 2100);
    expect(state.questionRun?.questionId).toBe("q2");
    expect(state.questionRun?.currentPlayerId).toBe("p1");
    // q2 has an image, so it opens IMAGE_PREPARE_MS after it is shown; moves before that are ignored
    expect(state.questionRun?.openedAt).toBe(2100 + IMAGE_PREPARE_MS);
    state = run(
      state,
      { type: "turn.pass", playerId: "p1" },
      2200,
    );
    expect(state.questionRun?.currentPlayerId).toBe("p1");
    state = run(
      state,
      { type: "turn.pass", playerId: "p1" },
      6000,
    );
    state = run(state, { type: "turn.hostPass", targetPlayerId: "p2" }, 6000);
    state = run(
      state,
      { type: "answer.submit", playerId: "p2", answer: "299792" },
      7000,
    );
    expect(state.questionRun?.phase).toBe("revealed");
    expect(state.ledger.at(-1)?.points).toBe(7);
  });

  it("runs buzzer lockout and awards the next correct player", () => {
    const quiz = exampleQuiz();
    quiz.rounds = [{ ...quiz.rounds[2]!, tiebreak: false }];
    let state = withPlayers(session({ quiz }));
    state = run(state, { type: "game.start" }, 10);
    const playerOneView = project(state, "player", "p1");
    expect(
      playerOneView.role === "player" && playerOneView.private.canBuzz,
    ).toBe(true);
    state = run(state, { type: "buzz", playerId: "p1" }, 20);
    state = run(
      state,
      { type: "timer.fired", timerId: "s1:q3:buzzClaim", purpose: "buzzClaim" },
      95,
    );
    state = run(
      state,
      { type: "answer.submit", playerId: "p1", answer: false },
      100,
    );
    expect(state.questionRun?.lockedOutPlayerIds).toContain("p1");
    state = run(state, { type: "buzz", playerId: "p2" }, 110);
    state = run(
      state,
      { type: "timer.fired", timerId: "s1:q3:buzzClaim", purpose: "buzzClaim" },
      185,
    );
    state = run(
      state,
      { type: "answer.submit", playerId: "p2", answer: true },
      200,
    );
    expect(state.questionRun?.phase).toBe("revealed");
    expect(state.questionRun?.winnerPlayerId).toBeNull();
    expect(state.ledger.map((entry) => entry.points)).toEqual([0, 10]);
  });

  it("resolves near-simultaneous buzzer claims with injected randomness", () => {
    const quiz = exampleQuiz();
    quiz.rounds = [{ ...quiz.rounds[2]!, tiebreak: false }];
    let state = withPlayers(session({ quiz }));
    state = run(state, { type: "game.start" }, 10);
    state = run(state, { type: "buzz", playerId: "p1" }, 20);
    state = run(state, { type: "buzz", playerId: "p2" }, 40);
    state = run(
      state,
      { type: "timer.fired", timerId: "s1:q3:buzzClaim", purpose: "buzzClaim" },
      95,
      () => 0.99,
    );
    expect(state.questionRun?.currentPlayerId).toBe("p2");
    expect(state.questionRun?.phase).toBe("open");
    expect(state.questionRun?.segmentPhase).toBe("buzzAnswering");
  });

  it("starts a tie-break only for tied leaders and ends on the first correct answer", () => {
    const quiz = exampleQuiz();
    const normalRound = {
      ...quiz.rounds[0]!,
      questions: [quiz.rounds[0]!.questions[0]!],
    };
    quiz.rounds = [normalRound, quiz.rounds[2]!];
    let state = withPlayers(session({ quiz }));
    state = run(state, { type: "game.start" }, 10);
    state = run(
      state,
      { type: "answer.submit", playerId: "p1", answer: ["a"] },
      20,
    );
    state = run(
      state,
      { type: "answer.submit", playerId: "p2", answer: ["a"] },
      30,
    );
    state = run(state, { type: "question.next" }, 40);
    expect(state.questionRun?.questionId).toBe("q3");
    expect(state.questionRun?.eligiblePlayerIds).toEqual(["p1", "p2"]);
    state = run(state, { type: "buzz", playerId: "p2" }, 50);
    state = run(
      state,
      { type: "timer.fired", timerId: "s1:q3:buzzClaim", purpose: "buzzClaim" },
      125,
    );
    state = run(
      state,
      { type: "answer.submit", playerId: "p2", answer: true },
      130,
    );
    expect(state.phase).toBe("ended");
    expect(state.questionRun?.winnerPlayerId).toBe("p2");
  });

  it("leaves an exhausted tie-break for an explicit host decision", () => {
    const quiz = exampleQuiz();
    const normalRound = {
      ...quiz.rounds[0]!,
      questions: [quiz.rounds[0]!.questions[0]!],
    };
    const tie = quiz.rounds[2]!;
    quiz.rounds = [
      normalRound,
      {
        ...tie,
        questions: [tie.questions[0]!, { ...tie.questions[0]!, id: "q4" }],
      },
    ];
    let state = withPlayers(session({ quiz }));
    state = run(state, { type: "game.start" }, 10);
    state = run(
      state,
      { type: "answer.submit", playerId: "p1", answer: ["a"] },
      20,
    );
    state = run(
      state,
      { type: "answer.submit", playerId: "p2", answer: ["a"] },
      30,
    );
    state = run(state, { type: "question.next" }, 40);
    state = run(state, { type: "buzz", playerId: "p1" }, 50);
    state = run(
      state,
      { type: "timer.fired", timerId: "s1:q3:buzzClaim", purpose: "buzzClaim" },
      125,
    );
    state = run(
      state,
      { type: "answer.submit", playerId: "p1", answer: false },
      130,
    );
    state = run(state, { type: "buzz", playerId: "p2" }, 140);
    state = run(
      state,
      { type: "timer.fired", timerId: "s1:q3:buzzClaim", purpose: "buzzClaim" },
      215,
    );
    state = run(
      state,
      { type: "answer.submit", playerId: "p2", answer: false },
      220,
    );
    state = run(
      state,
      { type: "timer.fired", timerId: "s1:q3:question", purpose: "question" },
      20_040,
    );
    state = run(state, { type: "question.next" }, 20_041);
    state = run(
      state,
      { type: "timer.fired", timerId: "s1:q4:question", purpose: "question" },
      40_041,
    );
    state = run(state, { type: "question.next" }, 40_042);
    expect(state.tieBreakStalemate).toBe(true);
    state = run(
      state,
      { type: "tiebreak.resolve", winnerPlayerId: "p2" },
      40_043,
    );
    expect(state.phase).toBe("ended");
    expect(state.winnerPlayerId).toBe("p2");
  });

  it("pauses and resumes the buzzer answer window and overall deadline", () => {
    const quiz = exampleQuiz();
    quiz.rounds = [quiz.rounds[2]!];
    let state = withPlayers(session({ quiz }));
    state = run(state, { type: "game.start" }, 100);
    state = run(state, { type: "buzz", playerId: "p1" }, 200);
    const before = state.questionRun!;
    state = run(state, { type: "game.pause" }, 300);
    expect(state.questionRun?.remainingMs).toBe(before.deadlineAt! - 300);
    const result = reduce(state, { type: "game.resume" }, 10_000, () => 0);
    state = result.session;
    expect(state.questionRun?.deadlineAt).toBe(
      10_000 + before.deadlineAt! - 300,
    );
    expect(
      result.effects.filter((effect) => effect.type === "scheduleTimer"),
    ).toHaveLength(2);
  });

  it("requires a host judgement for host-judged text and supports a verdict override", () => {
    const quiz = exampleQuiz();
    quiz.rounds = [
      {
        ...quiz.rounds[0]!,
        questions: [
          {
            id: "text",
            type: "text",
            prompt: { text: "Name it" },
            accepted: ["right"],
            judge: "host",
            settings: quiz.rounds[0]!.questions[0]!.settings,
          },
        ],
      },
    ];
    let state = withPlayers(session({ quiz }));
    state = run(state, { type: "game.start" }, 10);
    state = run(
      state,
      { type: "answer.submit", playerId: "p1", answer: "maybe" },
      20,
    );
    state = run(
      state,
      { type: "answer.submit", playerId: "p2", answer: "maybe" },
      30,
    );
    expect(state.questionRun?.phase).toBe("closed");
    expect(state.questionRun?.segmentPhase).toBe("judging");
    state = run(
      state,
      { type: "judge.decide", playerId: "p1", correct: true },
      40,
    );
    state = run(
      state,
      { type: "judge.decide", playerId: "p2", correct: false },
      50,
    );
    expect(state.questionRun?.phase).toBe("revealed");
    const previous = state.ledger[0]!;
    state = run(
      state,
      { type: "judge.decide", playerId: "p1", correct: false },
      60,
    );
    expect(state.ledger.find((entry) => entry.id === previous.id)?.voided).toBe(
      true,
    );
    expect(state.ledger.at(-1)?.points).toBe(0);
  });

  it("reveals hints at the eligible-player threshold", () => {
    let state = withPlayers(session());
    state = run(state, { type: "game.start" }, 10);
    state = run(state, { type: "hint.vote", playerId: "p1", hintIndex: 0 }, 11);
    expect(state.questionRun?.revealedHintIndexes).toEqual([]);
    state = run(state, { type: "hint.vote", playerId: "p2", hintIndex: 0 }, 12);
    expect(state.questionRun?.revealedHintIndexes).toEqual([0]);
  });

  it("projects player and spectator views without answer data", () => {
    const quiz = exampleQuiz();
    quiz.rounds[0]!.questions[0]!.hints!.push("UNREVEALED_SECRET_HINT");
    let state = withPlayers(session({ quiz }));
    state = run(state, { type: "game.start" }, 10);
    const player = project(state, "player", "p1", () => 0.5);
    const spectator = projectPublic(state);
    const serialized = JSON.stringify([player, spectator]);
    expect(serialized).not.toMatch(/"(?:correct|accepted|tolerance)"\s*:/);
    expect(serialized).not.toContain("UNREVEALED_SECRET_HINT");
    expect(projectReveal(state, 11)).toBeNull();
    expect(project(state, "spectator").role).toBe("spectator");
    state = run(state, { type: "hint.vote", playerId: "p1", hintIndex: 0 }, 12);
    state = run(state, { type: "hint.vote", playerId: "p2", hintIndex: 0 }, 13);
    const revealedPublic = JSON.stringify(projectPublic(state));
    expect(revealedPublic).toContain("It has a famous storm.");
    expect(revealedPublic).not.toContain("UNREVEALED_SECRET_HINT");
    const host = project(state, "host");
    expect(host.role).toBe("host");
    if (host.role === "host")
      expect(HostViewSchema.safeParse(host.view).success).toBe(true);
  });

  it("uses stable seeded option shuffles while keeping pinned choices fixed", () => {
    const options = [
      { id: "a" },
      { id: "b" },
      { id: "pin", pinned: true },
      { id: "c" },
    ];
    const first = optionOrder(options, createSeededRandom("s:q:p"));
    const second = optionOrder(options, createSeededRandom("s:q:p"));
    expect(first).toEqual(second);
    expect(first[2]).toBe("pin");
  });

  it("maintains ledger-derived totals throughout a generated command sequence", () => {
    let state = withPlayers(session());
    const clock = new FakeClock(10);
    state = run(state, { type: "game.start" }, clock.advanceBy(10));
    state = run(
      state,
      { type: "answer.submit", playerId: "p1", answer: ["b"] },
      clock.advanceBy(10),
    );
    state = run(
      state,
      { type: "question.cancel", reason: "property setup" },
      clock.advanceBy(10),
    );
    expect(state.ledger.some((entry) => entry.voided)).toBe(true);
    const random = createSeededRandom("ledger-property-seed");
    for (let i = 0; i < 256; i++) {
      const playerId = random() < 0.5 ? "p1" : "p2";
      const choice = Math.floor(random() * 8);
      const command: Parameters<typeof reduce>[1] =
        choice === 0
          ? { type: "game.start" }
          : choice === 1
            ? {
                type: "host.scoreAdjust",
                playerId,
                points: Math.floor(random() * 21) - 10,
                reason: "generated property command",
              }
            : choice === 2
              ? {
                  type: "question.cancel",
                  reason: "generated property command",
                }
              : choice === 3
                ? { type: "question.next" }
                : choice === 4
                  ? { type: "game.pause" }
                  : choice === 5
                    ? { type: "game.resume" }
                    : choice === 6
                      ? { type: "player.disconnect", playerId }
                      : { type: "player.reconnect", playerId };
      state = run(state, command, clock.advanceBy(100));
      const totals = new Map<string, number>();
      for (const entry of state.ledger)
        if (!entry.voided)
          totals.set(
            entry.playerId,
            (totals.get(entry.playerId) ?? 0) + entry.points,
          );
      const rows = leaderboard(state.ledger, Object.keys(state.players));
      for (const row of rows)
        expect(row.total).toBe(totals.get(row.playerId) ?? 0);
    }
  });
});
