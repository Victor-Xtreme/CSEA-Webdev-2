import type { ResolvedSettings } from "@quizroom/schema";

export type ScoringConfig = ResolvedSettings["scoring"];

/** Math.round can return -0; normalise it so equality checks and JSON stay clean. */
function integer(n: number): number {
  const rounded = Math.round(n);
  return rounded === 0 ? 0 : rounded;
}

/**
 * Base points at a given pass depth (round-robin).
 *   correct_d   = max(minCorrect,   correct   + d * correctDelta)
 *   incorrect_d = min(maxIncorrect, incorrect + d * incorrectDelta)
 * Without an `onPass` config, passing changes nothing.
 * minCorrect and maxIncorrect default to 0, so a reward never goes negative
 * and a wrong answer never turns into a gain, however many passes there are.
 */
export function pointsAtDepth(scoring: ScoringConfig, depth: number): { correct: number; incorrect: number } {
  const onPass = scoring.onPass;
  if (!onPass || depth <= 0) return { correct: scoring.correct, incorrect: scoring.incorrect };
  const minCorrect = onPass.minCorrect ?? 0;
  const maxIncorrect = onPass.maxIncorrect ?? 0;
  return {
    correct: Math.max(minCorrect, scoring.correct + depth * onPass.correctDelta),
    incorrect: Math.min(maxIncorrect, scoring.incorrect + depth * onPass.incorrectDelta),
  };
}

export type SpeedContext = {
  elapsedMs: number;  // server time from open (or turn start) to the server receiving the answer
  durationMs: number; // the time limit that applied
  rank: number;       // 1-based position among the correct answers, in arrival order (rank mode only)
};

/** Multiplier applied to a correct answer's points. Never applied to penalties. */
export function speedFactor(speed: ScoringConfig["speed"], ctx: SpeedContext): number {
  switch (speed.mode) {
    case "none":
      return 1;
    case "timeDecay": {
      const ratio = ctx.durationMs > 0 ? Math.min(1, Math.max(0, ctx.elapsedMs / ctx.durationMs)) : 1;
      return 1 - (1 - speed.minFraction) * ratio;
    }
    case "rank":
      return speed.multipliers[Math.max(1, Math.floor(ctx.rank)) - 1] ?? speed.rest;
  }
}

export type ScoreAttemptInput = {
  scoring: ScoringConfig;
  verdict: "correct" | "incorrect";
  depth?: number; // pass depth, default 0
  elapsedMs: number;
  durationMs: number;
  rank?: number;  // default 1
};

/** Points for one graded attempt, rounded to an integer. */
export function scoreAttempt(input: ScoreAttemptInput): number {
  const { scoring, verdict, depth = 0, elapsedMs, durationMs, rank = 1 } = input;
  const base = pointsAtDepth(scoring, depth);
  if (verdict === "incorrect") return integer(base.incorrect);
  return integer(base.correct * speedFactor(scoring.speed, { elapsedMs, durationMs, rank }));
}

/** Points for a player who was eligible but did not answer in time. */
export function scoreNoAnswer(scoring: ScoringConfig): number {
  return integer(scoring.noAnswer);
}