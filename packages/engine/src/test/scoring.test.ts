import { describe, expect, it } from "vitest";
import type { ResolvedSettings } from "@quizroom/schema";
import { pointsAtDepth, scoreAttempt, scoreNoAnswer, speedFactor } from "../scoring/points.js";
import { appendEntries, sumByPlayer, voidAttempt, voidQuestion, type LedgerLike } from "../scoring/ledger.js";
import { leaderboard } from "../scoring/leaderboard.js";

type Scoring = ResolvedSettings["scoring"];
const base: Scoring = { correct: 10, incorrect: -5, noAnswer: 0, speed: { mode: "none" } };
const withPass: Scoring = { ...base, onPass: { correctDelta: -3, incorrectDelta: 2, minCorrect: 1, maxIncorrect: 0 } };

describe("pointsAtDepth", () => {
  it.each([
    [0, { correct: 10, incorrect: -5 }],
    [1, { correct: 7, incorrect: -3 }],
    [2, { correct: 4, incorrect: -1 }],
    [3, { correct: 1, incorrect: 0 }],  // floor and ceiling both reached
    [10, { correct: 1, incorrect: 0 }],
  ])("depth %d", (depth, expected) => {
    expect(pointsAtDepth(withPass, depth)).toEqual(expected);
  });

  it("changes nothing without an onPass config", () => {
    expect(pointsAtDepth(base, 3)).toEqual({ correct: 10, incorrect: -5 });
  });

  it("defaults the floor and ceiling to 0", () => {
    const s: Scoring = { ...base, onPass: { correctDelta: -3, incorrectDelta: 2 } };
    expect(pointsAtDepth(s, 4)).toEqual({ correct: 0, incorrect: 0 });
  });
});

describe("speedFactor", () => {
  const ctx = { elapsedMs: 0, durationMs: 10_000, rank: 1 };

  it("none is always 1", () => {
    expect(speedFactor({ mode: "none" }, { ...ctx, elapsedMs: 9999 })).toBe(1);
  });

  it.each([
    [0, 1], [5000, 0.75], [10_000, 0.5], [20_000, 0.5], [-100, 1],
  ])("timeDecay at %d ms → %f", (elapsedMs, expected) => {
    expect(speedFactor({ mode: "timeDecay", minFraction: 0.5 }, { ...ctx, elapsedMs })).toBeCloseTo(expected);
  });

  it("timeDecay with a zero duration gives the minimum", () => {
    expect(speedFactor({ mode: "timeDecay", minFraction: 0.5 }, { ...ctx, durationMs: 0 })).toBe(0.5);
  });

  it.each([[1, 1], [2, 0.8], [3, 0.6], [4, 0.5], [10, 0.5], [0, 1]])("rank %d → %f", (rank, expected) => {
    expect(speedFactor({ mode: "rank", multipliers: [1, 0.8, 0.6], rest: 0.5 }, { ...ctx, rank })).toBeCloseTo(expected);
  });
});

describe("scoreAttempt", () => {
  const t = { elapsedMs: 0, durationMs: 10_000 };

  it("scores a plain correct and incorrect answer", () => {
    expect(scoreAttempt({ scoring: base, verdict: "correct", ...t })).toBe(10);
    expect(scoreAttempt({ scoring: base, verdict: "incorrect", ...t })).toBe(-5);
  });

  it("applies time decay to correct answers, rounded", () => {
    const s: Scoring = { ...base, speed: { mode: "timeDecay", minFraction: 0.5 } };
    expect(scoreAttempt({ scoring: s, verdict: "correct", elapsedMs: 5000, durationMs: 10_000 })).toBe(8); // 7.5 rounds up
    expect(scoreAttempt({ scoring: s, verdict: "correct", elapsedMs: 10_000, durationMs: 10_000 })).toBe(5);
  });

  it("applies rank multipliers to correct answers", () => {
    const s: Scoring = { ...base, speed: { mode: "rank", multipliers: [1, 0.8, 0.6], rest: 0.5 } };
    expect(scoreAttempt({ scoring: s, verdict: "correct", rank: 2, ...t })).toBe(8);
    expect(scoreAttempt({ scoring: s, verdict: "correct", rank: 9, ...t })).toBe(5);
  });

  it("never applies speed to a penalty", () => {
    const s: Scoring = { ...base, speed: { mode: "rank", multipliers: [1, 0.8], rest: 0.1 } };
    expect(scoreAttempt({ scoring: s, verdict: "incorrect", rank: 5, ...t })).toBe(-5);
  });

  it("combines pass depth and speed", () => {
    expect(scoreAttempt({ scoring: withPass, verdict: "correct", depth: 1, ...t })).toBe(7);
    expect(scoreAttempt({ scoring: withPass, verdict: "incorrect", depth: 1, ...t })).toBe(-3);
    const s: Scoring = { ...withPass, speed: { mode: "timeDecay", minFraction: 0.5 } };
    expect(scoreAttempt({ scoring: s, verdict: "correct", depth: 1, elapsedMs: 10_000, durationMs: 10_000 })).toBe(4); // 3.5
  });

  it("never returns -0", () => {
    const s: Scoring = { ...base, incorrect: -0.2 };
    expect(scoreAttempt({ scoring: s, verdict: "incorrect", ...t })).toBe(0);
  });

  it("scores a no-answer", () => {
    expect(scoreNoAnswer(base)).toBe(0);
    expect(scoreNoAnswer({ ...base, noAnswer: -2 })).toBe(-2);
  });
});

type E = LedgerLike & { id: string };
const e = (id: string, playerId: string, questionId: string | null, points: number, attemptId?: string): E =>
  ({ id, playerId, questionId, points, voided: false, ...(attemptId ? { attemptId } : {}) });

describe("ledger", () => {
  const ledger: E[] = [
    e("1", "p1", "q1", 10, "a1"),
    e("2", "p2", "q1", -5, "a2"),
    e("3", "p1", "q2", 10, "a3"),
    e("4", "p2", null, 3), // manual adjustment
  ];

  it("sums non-voided entries per player", () => {
    expect(sumByPlayer(ledger)).toEqual(new Map([["p1", 20], ["p2", -2]]));
  });

  it("voids every entry for a question and leaves adjustments and other questions alone", () => {
    const after = voidQuestion(ledger, "q1");
    expect(after.map((x) => x.voided)).toEqual([true, true, false, false]);
    expect(sumByPlayer(after)).toEqual(new Map([["p1", 10], ["p2", 3]]));
  });

  it("does not mutate its input and keeps unchanged entries as the same objects", () => {
    const after = voidQuestion(ledger, "q1");
    expect(ledger.every((x) => !x.voided)).toBe(true);
    expect(after[2]).toBe(ledger[2]);
  });

  it("voiding is idempotent", () => {
    const once = voidQuestion(ledger, "q1");
    expect(voidQuestion(once, "q1")).toEqual(once);
  });

  it("voids by attempt, then a corrected entry can be appended", () => {
    const corrected = appendEntries(voidAttempt(ledger, "a2"), e("5", "p2", "q1", 10, "a2b"));
    expect(sumByPlayer(corrected)).toEqual(new Map([["p1", 20], ["p2", 13]]));
  });
});

describe("leaderboard", () => {
  const ids = ["p1", "p2", "p3", "p4"];

  it("ranks by total, ties share a rank and skip the next", () => {
    const ledger = [e("1", "p1", "q1", 10), e("2", "p2", "q1", 10), e("3", "p3", "q1", 5), e("4", "p4", "q1", 20)];
    expect(leaderboard(ledger, ids)).toEqual([
      { playerId: "p4", total: 20, rank: 1 },
      { playerId: "p1", total: 10, rank: 2 },
      { playerId: "p2", total: 10, rank: 2 },
      { playerId: "p3", total: 5, rank: 4 },
    ]);
  });

  it("lists players with no entries at 0, in join order", () => {
    expect(leaderboard([], ids).map((r) => [r.playerId, r.total, r.rank])).toEqual([
      ["p1", 0, 1], ["p2", 0, 1], ["p3", 0, 1], ["p4", 0, 1],
    ]);
  });

  it("ignores voided entries and entries for unlisted players", () => {
    const ledger = [e("1", "p1", "q1", 10), { ...e("2", "p2", "q1", 99), voided: true }, e("3", "ghost", "q1", 50)];
    const rows = leaderboard(ledger, ["p1", "p2"]);
    expect(rows).toEqual([
      { playerId: "p1", total: 10, rank: 1 },
      { playerId: "p2", total: 0, rank: 2 },
    ]);
  });

  it("allows negative totals by default and floors them when asked", () => {
    const ledger = [e("1", "p1", "q1", -5), e("2", "p2", "q1", 3)];
    expect(leaderboard(ledger, ["p1", "p2"])[1]).toEqual({ playerId: "p1", total: -5, rank: 2 });
    expect(leaderboard(ledger, ["p1", "p2"], false)[1]).toEqual({ playerId: "p1", total: 0, rank: 2 });
  });

  it("changes after a cancel", () => {
    const ledger = [e("1", "p1", "q1", 10), e("2", "p2", "q2", 5)];
    expect(leaderboard(voidQuestion(ledger, "q1"), ["p1", "p2"])[0]!.playerId).toBe("p2");
  });
});