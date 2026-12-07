import { normalizeText } from "./normalize.js";
import type { Answer, TextQuestion, Verdict } from "./types.js";

export function gradeText(question: TextQuestion, answer: Answer): Verdict {
  if (!("text" in answer) || typeof answer.text !== "string") return "invalid";
  if (answer.text.trim() === "") return "invalid";
  if (question.judge === "host") return "pending";

  const submitted = normalizeText(answer.text, question.match);
  if (submitted === "") return "incorrect"; // e.g. "???" with punctuation ignored: never matches
  return question.accepted.some((accepted) => {
    const normalized = normalizeText(accepted, question.match);
    return normalized !== "" && normalized === submitted;
  })
    ? "correct"
    : "incorrect";
}
