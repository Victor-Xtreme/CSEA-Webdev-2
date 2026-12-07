import type { z } from "zod";
import type { QuizSchema } from "./quiz.js";

type QuizInput = z.infer<typeof QuizSchema>;
type Settings = NonNullable<QuizInput["defaults"]>;
type Scoring = NonNullable<Settings["scoring"]>;
type Round = QuizInput["rounds"][number];
type Question = Round["questions"][number];

export type ResolvedSettings = {
  timeLimitSec: number;
  shuffleOptions: boolean;
  scoring: {
    correct: number;
    incorrect: number;
    noAnswer: number;
    speed: NonNullable<Scoring["speed"]>;
    onPass?: Scoring["onPass"];
  };
  hintVoting: { ratio: number; minVotes: number };
};

// Distributive, so the discriminated unions on `type` and `segment` survive.
export type ResolvedQuestion = Question extends infer Q
  ? Q extends unknown
    ? Omit<Q, "settings"> & { settings: ResolvedSettings }
    : never
  : never;
export type ResolvedRound = Round extends infer R
  ? R extends unknown
    ? Omit<R, "defaults" | "questions"> & { questions: ResolvedQuestion[] }
    : never
  : never;
export type ResolvedQuiz = Omit<QuizInput, "defaults" | "rules" | "rounds"> & {
  rules: { allowNegativeTotal: boolean };
  rounds: ResolvedRound[];
};

export const BUILT_IN: ResolvedSettings = {
  timeLimitSec: 20,
  shuffleOptions: false,
  scoring: { correct: 10, incorrect: 0, noAnswer: 0, speed: { mode: "none" } },
  hintVoting: { ratio: 1 / 3, minVotes: 2 },
};

function mergeScoring(
  base: ResolvedSettings["scoring"],
  over?: Scoring,
): ResolvedSettings["scoring"] {
  if (!over) return base;
  return {
    correct: over.correct ?? base.correct,
    incorrect: over.incorrect ?? base.incorrect,
    noAnswer: over.noAnswer ?? base.noAnswer,
    speed: over.speed ?? base.speed, // tagged union: replaced wholesale, never merged
    onPass: over.onPass ? { ...base.onPass, ...over.onPass } : base.onPass, // plain object: field by field
  };
}

function mergeSettings(
  base: ResolvedSettings,
  over?: Settings,
): ResolvedSettings {
  if (!over) return base;
  return {
    timeLimitSec: over.timeLimitSec ?? base.timeLimitSec,
    shuffleOptions: over.shuffleOptions ?? base.shuffleOptions,
    scoring: mergeScoring(base.scoring, over.scoring),
    hintVoting: {
      ratio: over.hintVoting?.ratio ?? base.hintVoting.ratio,
      minVotes: over.hintVoting?.minVotes ?? base.hintVoting.minVotes,
    },
  };
}

function resolveQuestion(
  question: Question,
  roundSettings: ResolvedSettings,
): ResolvedQuestion {
  const { settings, ...rest } = question;
  return {
    ...rest,
    settings: structuredClone(mergeSettings(roundSettings, settings)), // each question owns its copy
  } as ResolvedQuestion;
}

function resolveRound(
  round: Round,
  quizSettings: ResolvedSettings,
): ResolvedRound {
  const { defaults, questions, ...rest } = round;
  const roundSettings = mergeSettings(quizSettings, defaults);
  return {
    ...rest,
    questions: questions.map((q) => resolveQuestion(q, roundSettings)),
  } as ResolvedRound;
}

/** Layers, lowest to highest: built-in, quiz.defaults, round.defaults, question.settings. */
export function resolveQuiz(quiz: QuizInput): ResolvedQuiz {
  const src = structuredClone(quiz); // the resolved copy shares nothing with the input
  const { defaults, rules, rounds, ...rest } = src;
  const quizSettings = mergeSettings(BUILT_IN, defaults);
  return {
    ...rest,
    rules: { allowNegativeTotal: rules?.allowNegativeTotal ?? true },
    rounds: rounds.map((round) => resolveRound(round, quizSettings)),
  };
}
