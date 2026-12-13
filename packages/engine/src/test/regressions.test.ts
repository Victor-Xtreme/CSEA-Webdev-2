import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  HostViewSchema,
  PrivatePlayerViewSchema,
  PublicViewSchema,
  RevealViewSchema,
  importQuiz,
  resolveQuiz,
  type Session,
} from "@quizroom/schema";
import { projectHost, projectPrivate, projectPublic, projectReveal } from "../project.js";
import { reduce } from "../reduce.js";
import type { Command } from "../command.js";

const fixture = JSON.parse(
  readFileSync(new URL("../../../schema/fixtures/valid/example.json", import.meta.url), "utf8"),
);
const exampleQuiz = () => resolveQuiz(importQuiz(JSON.stringify(fixture)));

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: "s1", roomCode: "ABC234", hostId: "test-host", roomName: "test-room", phase: "lobby", quiz: exampleQuiz(), players: {},
    currentRoundIndex: -1, currentQuestionIndex: -1, questionRun: null, ledger: [],
    createdAt: 0, startedAt: null, finishedAt: null, revision: 0,
    tieBreakEligiblePlayerIds: null, pauseStartedAt: null, ...overrides,
  };
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type TestCommand = DistributiveOmit<Command, "questionId"> & { questionId?: string };

const run = (state: Session, command: TestCommand, at: number): Session => {
  const questionId = command.questionId ?? state.questionRun?.questionId ?? "none";
  return reduce(state, { ...command, questionId } as Command, at, () => 0).session;
};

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
    const result = reduce(
      state,
      { type: "answer.submit", playerId: "p1", questionId: "q2", answer: ["1", "2"] },
      4000,
      () => 0,
    );
    expect(result.effects).toContainEqual({
      type: "protocolError", playerId: "p1", code: "INVALID_ANSWER", message: expect.any(String),
    });
    expect(result.session.questionRun?.attempts.p1).toBeUndefined();
  });

  it("measures round-robin elapsed time from the start of the turn", () => {
    let state = run(withPlayers(roundRobinOnly()), { type: "game.start" }, 10);
    state = run(state, { type: "turn.pass", playerId: "p1" }, 5000);
    state = run(state, { type: "turn.hostPass", targetPlayerId: "p2" }, 5000);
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

const answer = (playerId: string, a: string | string[] | boolean | number) =>
  ({ type: "answer.submit", playerId, answer: a }) as const;

const buzzerOnly = () => {
  const quiz = exampleQuiz();
  quiz.rounds = [{ ...quiz.rounds[2]!, tiebreak: false }];
  return quiz;
};

describe("question ids", () => {
  it("refuses a late answer that names the previous question", () => {
    let state = run(withPlayers(session()), { type: "game.start" }, 10);
    state = run(state, answer("p1", ["b"]), 1000);
    state = run(state, answer("p2", ["a"]), 2000);
    state = run(state, { type: "question.next" }, 2100); // q2 opens
    const result = reduce(
      state,
      { type: "answer.submit", playerId: "p1", questionId: "q1", answer: "299792" },
      9000,
      () => 0,
    );
    expect(result.effects).toContainEqual({
      type: "protocolError", playerId: "p1", code: "STALE_QUESTION", message: expect.any(String),
    });
    expect(result.session).toBe(state);
  });

  it("refuses stale buzz, pass and hint votes too", () => {
    const state = run(withPlayers(session({ quiz: buzzerOnly() })), { type: "game.start" }, 10);
    for (const command of [
      { type: "buzz", playerId: "p1", questionId: "old" },
      { type: "turn.pass", playerId: "p1", questionId: "old" },
      { type: "turn.cancel", playerId: "p1", questionId: "old" },
      { type: "hint.vote", playerId: "p1", questionId: "old", hintIndex: 0 },
    ] as const) {
      const result = reduce(state, command, 20, () => 0);
      expect(result.session).toBe(state);
      expect(result.effects).toContainEqual({
        type: "protocolError", playerId: "p1", code: "STALE_QUESTION", message: expect.any(String),
      });
    }
  });

  it("drops a host command for a question that has moved on, and honours a matching one", () => {
    const state = run(withPlayers(session()), { type: "game.start" }, 10);
    const stale = reduce(state, { type: "question.cancel", questionId: "q-old" }, 20, () => 0);
    expect(stale.session).toBe(state);
    expect(stale.effects).toContainEqual(expect.objectContaining({ type: "log", level: "warn" }));
    const fresh = reduce(state, { type: "question.cancel", questionId: "q1" }, 20, () => 0);
    expect(fresh.session.questionRun?.phase).toBe("cancelled");
  });
});

describe("image questions open late", () => {
  it("refuses answers and moves until the question has opened", () => {
    const state = run(withPlayers(roundRobinOnly()), { type: "game.start" }, 10);
    expect(state.questionRun?.openedAt).toBe(3010);
    const early = reduce(state, { type: "answer.submit", playerId: "p1", questionId: "q2", answer: "299792" }, 1000, () => 0);
    expect(early.effects).toContainEqual({
      type: "protocolError", playerId: "p1", code: "NOT_ACCEPTING_ANSWERS", message: expect.any(String),
    });
    const passed = run(state, { type: "turn.pass", playerId: "p1" }, 1000);
    expect(passed.questionRun?.currentPlayerId).toBe("p1");
    const open = run(state, answer("p1", "299792"), 3500);
    expect(open.questionRun?.attempts.p1?.elapsedMs).toBe(490);
    expect(open.questionRun?.phase).toBe("revealed");
  });
});

describe("no-answer points", () => {
  it("are still given in an everyone round", () => {
    const quiz = exampleQuiz();
    quiz.rounds[0]!.questions[0]!.settings.scoring.noAnswer = -2;
    let state = run(withPlayers(session({ quiz })), { type: "game.start" }, 10);
    state = run(state, answer("p1", ["b"]), 1000);
    state = run(state, { type: "timer.fired", timerId: "s1:q1:question", purpose: "question" }, 30_000);
    expect(state.ledger.filter((e) => e.playerId === "p2").map((e) => e.points)).toEqual([-2]);
  });

  it("are not given to players who never buzzed in a buzzer round", () => {
    const quiz = buzzerOnly();
    quiz.rounds[0]!.questions[0]!.settings.scoring.noAnswer = -2;
    let state = run(withPlayers(session({ quiz })), { type: "game.start" }, 10);
    state = run(state, { type: "buzz", playerId: "p1" }, 20);
    state = run(state, { type: "timer.fired", timerId: "s1:q3:buzzClaim", purpose: "buzzClaim" }, 200);
    state = run(state, answer("p1", false), 300); // wrong: q3 is true
    state = run(state, { type: "timer.fired", timerId: "s1:q3:question", purpose: "question" }, 25_000);
    expect(state.questionRun?.phase).toBe("revealed");
    expect(state.ledger.filter((e) => e.playerId === "p2")).toEqual([]);
    expect(state.ledger.filter((e) => e.playerId === "p1")).toHaveLength(1);
  });
});

describe("kicked players", () => {
  it("are left out of the public player list and the leaderboard, but their history stays", () => {
    let state = run(withPlayers(session()), { type: "game.start" }, 10);
    state = run(state, answer("p1", ["b"]), 1000);
    state = run(state, answer("p2", ["a"]), 2000);
    state = run(state, { type: "player.kick", playerId: "p1" }, 3000);
    const view = projectPublic(state);
    expect(view.leaderboard.map((row) => row.playerId)).toEqual(["p2"]);
    expect(view.players.map((player) => player.id)).toEqual(["p2"]);
    expect(state.ledger.some((entry) => entry.playerId === "p1")).toBe(true);
  });

  it("do not cause or take part in a tie-break", () => {
    const build = () => {
      const quiz = exampleQuiz();
      quiz.rounds = [quiz.rounds[0]!, quiz.rounds[2]!];
      quiz.rounds[0]!.questions[0]!.settings.scoring.speed = { mode: "none" };
      let state = withPlayers(session({ quiz }));
      state = run(state, { type: "player.join", playerId: "p3", displayName: "Three" }, 3);
      state = run(state, { type: "game.start" }, 10);
      state = run(state, answer("p1", ["b"]), 1000);
      state = run(state, answer("p2", ["b"]), 1100);
      return run(state, answer("p3", ["a"]), 1200); // 10, 10, 0
    };
    const tied = run(build(), { type: "question.next" }, 2000);
    expect(tied.questionRun?.questionId).toBe("q3");
    expect(tied.tieBreakEligiblePlayerIds).toEqual(["p1", "p2"]);

    let kicked = run(build(), { type: "player.kick", playerId: "p2" }, 1500);
    kicked = run(kicked, { type: "question.next" }, 2000);
    expect(kicked.phase).toBe("ended");
    expect(kicked.tieBreakEligiblePlayerIds).toBeNull();
  });
});

describe("what the public view now says", () => {
  it("projects MCQ option text instead of internal option ids in answer reveals and host history", () => {
    let state = run(withPlayers(session()), { type: "game.start" }, 10);
    state = run(state, answer("p1", "a"), 1000);
    state = run(state, answer("p2", ["b"]), 2000);

    expect(projectReveal(state, 2000)?.answer).toEqual(["Jupiter"]);
    expect(projectHost(state).answerHistory.map((entry) => entry.answer)).toEqual(["Mars", ["Jupiter"]]);
  });

  it("marks multi-select questions without exposing their answer key", () => {
    const quiz = exampleQuiz();
    const question = quiz.rounds[0]!.questions[0]!;
    if (question.type !== "mcq") throw new Error("Expected the first fixture question to be MCQ");
    question.correct = ["a", "b"];
    const state = run(withPlayers(session({ quiz })), { type: "game.start" }, 10);
    const content = projectPublic(state).question?.content;
    expect(content?.type).toBe("mcq");
    if (content?.type !== "mcq") throw new Error("Expected public MCQ content");
    expect(content.multiple).toBe(true);
    expect(JSON.stringify(content)).not.toContain('"correct"');
  });

  it("shows whose turn it is and what is at stake in a round-robin round", () => {
    let state = run(withPlayers(roundRobinOnly()), { type: "game.start" }, 10);
    expect(projectPublic(state).question).toMatchObject({
      segment: "roundRobin", tiebreak: false, buzz: null,
      stakes: { ifCorrect: 10, ifIncorrect: -5 },
      turn: { playerId: "p1", passCount: 0, maxPasses: 2, passTo: ["random", "selected"], allowCancel: true, awaitingHostPass: false },
      hintProgress: { total: 0, votes: 0, needed: 0 },
    });
    state = run(state, { type: "turn.pass", playerId: "p1" }, 5000);
    expect(projectPublic(state).question?.turn?.awaitingHostPass).toBe(true);
    state = run(state, { type: "turn.hostPass", targetPlayerId: "p2" }, 5000);
    expect(projectPublic(state).question).toMatchObject({
      stakes: { ifCorrect: 7, ifIncorrect: -3 },
      turn: { playerId: "p2", passCount: 1, maxPasses: 2 },
    });
  });

  it("shows who has the floor and who is locked out in a buzzer round", () => {
    let state = run(withPlayers(session({ quiz: buzzerOnly() })), { type: "game.start" }, 10);
    expect(projectPublic(state).question).toMatchObject({ segment: "buzzer", turn: null, buzz: { claimedBy: null, lockedOut: [] } });
    state = run(state, { type: "buzz", playerId: "p1" }, 20);
    state = run(state, { type: "timer.fired", timerId: "s1:q3:buzzClaim", purpose: "buzzClaim" }, 200);
    expect(projectPublic(state).question?.buzz).toEqual({ claimedBy: "p1", lockedOut: [] });
    state = run(state, answer("p1", false), 300);
    expect(projectPublic(state).question?.buzz).toEqual({ claimedBy: null, lockedOut: ["p1"] });
  });

  it("shows hint progress", () => {
    let state = run(withPlayers(session()), { type: "game.start" }, 10);
    expect(projectPublic(state).question?.hintProgress).toEqual({ total: 1, votes: 0, needed: 2 });
    state = run(state, { type: "hint.vote", playerId: "p1", hintIndex: 0 }, 11);
    expect(projectPublic(state).question?.hintProgress).toEqual({ total: 1, votes: 1, needed: 2 });
  });

  it("publishes answered player ids without exposing submitted answers", () => {
    let state = run(withPlayers(session()), { type: "game.start" }, 10);
    state = run(state, answer("p1", ["b"]), 1000);
    const view = projectPublic(state);
    expect(view.answeredPlayerIds).toEqual(["p1"]);
    expect(JSON.stringify(view)).not.toContain('"answer":"b"');
  });
});

describe("projections match their schemas and effects stay typed", () => {
  const states = (): [string, Session][] => {
    const lobby = withPlayers(session());
    const running = run(lobby, { type: "game.start" }, 10);
    const revealed = run(run(running, answer("p1", ["b"]), 1000), answer("p2", ["a"]), 2000);
    const roundRobin = run(withPlayers(roundRobinOnly()), { type: "game.start" }, 10);
    const buzzer = run(withPlayers(session({ quiz: buzzerOnly() })), { type: "game.start" }, 10);
    return [["lobby", lobby], ["running", running], ["revealed", revealed], ["roundRobin", roundRobin], ["buzzer", buzzer]];
  };

  it.each(["lobby", "running", "revealed", "roundRobin", "buzzer"])("%s", (name) => {
    const state = states().find(([n]) => n === name)![1];
    const results: { success: boolean; error?: { issues: unknown[] } }[] = [
      PublicViewSchema.safeParse(projectPublic(state)),
      PrivatePlayerViewSchema.safeParse(projectPrivate(state, "p1")),
      HostViewSchema.safeParse(projectHost(state)),
    ];
    const reveal = projectReveal(state, 1);
    if (reveal) results.push(RevealViewSchema.safeParse(reveal));
    for (const result of results) {
      if (!result.success) console.log(name, JSON.stringify(result.error?.issues.slice(0, 3)));
      expect(result.success).toBe(true);
    }
  });

  it("only ever broadcasts view projections", () => {
    const events = new Set<string>();
    let state = withPlayers(session());
    const send = (command: TestCommand, at: number) => {
      const questionId = command.questionId ?? state.questionRun?.questionId ?? "none";
      const result = reduce(state, { ...command, questionId } as Command, at, () => 0);
      for (const effect of result.effects) if (effect.type === "broadcast") events.add(`${effect.channel}:${effect.event}`);
      state = result.session;
    };
    send({ type: "game.start" }, 10);
    send(answer("p1", ["b"]), 1000);
    send(answer("p2", ["a"]), 2000);
    send({ type: "question.next" }, 2100);
    send({ type: "game.end" }, 3000);
    expect([...events].sort()).toEqual([
      "all:view.reveal", "host:view.host", "players:view.private", "public:view.public",
    ]);
  });
});
