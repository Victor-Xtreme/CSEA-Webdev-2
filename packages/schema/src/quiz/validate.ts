import { z } from "zod";
import { QuizSchema } from "./quiz.js";

export const MAX_QUIZ_BYTES = 1_000_000;

export function validateQuiz(input: unknown) {
  const parsed = QuizSchema.safeParse(input);
  if (!parsed.success) return parsed;

  const issues: z.core.$ZodIssue[] = [];
  const ids = new Set<string>();
  const addId = (id: string, path: (string | number)[]) => {
    if (ids.has(id))
      issues.push({ code: "custom", path, message: `Duplicate id: ${id}` });
    ids.add(id);
  };

  parsed.data.rounds.forEach((round, ri) => {
    addId(round.id, ["rounds", ri, "id"]);
    if (round.tiebreak && round.segment !== "buzzer") {
      issues.push({
        code: "custom",
        path: ["rounds", ri, "tiebreak"],
        message: "A tiebreak round must use the buzzer segment",
      });
    }
    round.questions.forEach((question, qi) => {
      const path = ["rounds", ri, "questions", qi] as (string | number)[];
      addId(question.id, [...path, "id"]);
      if (question.type === "mcq") {
        const optionIds = new Set<string>();
        question.options.forEach((option, oi) => {
          if (optionIds.has(option.id))
            issues.push({
              code: "custom",
              path: [...path, "options", oi, "id"],
              message: `Duplicate option id: ${option.id}`,
            });
          optionIds.add(option.id);
        });
        question.correct.forEach((id, ci) => {
          if (!optionIds.has(id))
            issues.push({
              code: "custom",
              path: [...path, "correct", ci],
              message: `Unknown option id: ${id}`,
            });
        });
        if (new Set(question.correct).size !== question.correct.length)
          issues.push({
            code: "custom",
            path: [...path, "correct"],
            message: "Correct option ids must be unique",
          });
      }
      if (
        question.type === "text" &&
        question.accepted.some((answer) => answer.trim().length === 0)
      ) {
        issues.push({
          code: "custom",
          path: [...path, "accepted"],
          message: "Accepted answers must not be blank",
        });
      }
    });
  });

  if (parsed.data.defaults?.scoring) {
    checkScoring(parsed.data.defaults.scoring, ["defaults", "scoring"], issues);
  }
  parsed.data.rounds.forEach((round, ri) => {
    if (round.defaults?.scoring)
      checkScoring(
        round.defaults.scoring,
        ["rounds", ri, "defaults", "scoring"],
        issues,
      );
    round.questions.forEach((question, qi) => {
      if (question.settings?.scoring)
        checkScoring(
          question.settings.scoring,
          ["rounds", ri, "questions", qi, "settings", "scoring"],
          issues,
        );
    });
  });

  return issues.length
    ? { success: false as const, error: new z.ZodError(issues) }
    : parsed;
}

function checkScoring(
  scoring: {
    speed?: { mode: string; multipliers?: number[] };
    onPass?: { minCorrect?: number; maxIncorrect?: number };
  },
  path: (string | number)[],
  issues: z.core.$ZodIssue[],
) {
  if (scoring.speed?.mode === "rank") {
    const values = scoring.speed.multipliers ?? [];
    if (values.some((value, i) => i > 0 && value > values[i - 1]!))
      issues.push({
        code: "custom",
        path: [...path, "speed", "multipliers"],
        message: "Rank multipliers must be non-increasing",
      });
  }
}
