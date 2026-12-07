import type { Answer, TrueFalseQuestion, Verdict } from "./types.js";

export function gradeTrueFalse(
  question: TrueFalseQuestion,
  answer: Answer,
): Verdict {
  if (!("value" in answer) || typeof answer.value !== "boolean")
    return "invalid";
  return answer.value === question.correct ? "correct" : "incorrect";
}
