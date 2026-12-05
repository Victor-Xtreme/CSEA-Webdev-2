import type { Quiz, Round, Question } from "./quiz.js";
import type { Settings } from "./settings.js";

export type ResolvedQuestion = Question & { resolvedSettings: Required<Settings> };
export type ResolvedRound = Omit<Round, "questions"> & { questions: ResolvedQuestion[] };
export type ResolvedQuiz = Omit<Quiz, "rounds"> & { rounds: ResolvedRound[] };

const BASE_SETTINGS: Required<Settings> = {
  timeLimitSec: 20,
  shuffleOptions: false,
  scoring: { correct: 10, incorrect: 0, noAnswer: 0, speed: { mode: "none" } },
  hintVoting: { ratio: 1 / 3, minVotes: 1 },
};

function mergeSettings(...values: (Settings | undefined)[]): Required<Settings> {
  const result: Required<Settings> = structuredClone(BASE_SETTINGS);
  for (const value of values) {
    if (!value) continue;
    if (value.timeLimitSec !== undefined) result.timeLimitSec = value.timeLimitSec;
    if (value.shuffleOptions !== undefined) result.shuffleOptions = value.shuffleOptions;
    if (value.scoring) result.scoring = { ...result.scoring, ...value.scoring, ...(value.scoring.speed ? { speed: value.scoring.speed } : {}) };
    if (value.hintVoting) result.hintVoting = { ...result.hintVoting, ...value.hintVoting };
  }
  return result;
}

export function resolveQuiz(quiz: Quiz): ResolvedQuiz {
  return {
    ...quiz,
    rounds: quiz.rounds.map((round) => ({
      ...round,
      questions: round.questions.map((question) => ({
        ...question,
        resolvedSettings: mergeSettings(quiz.defaults, round.defaults, question.settings),
      })),
    })) as ResolvedRound[],
  };
}
