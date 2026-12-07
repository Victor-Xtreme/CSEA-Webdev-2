import type { Answer, McqQuestion, Verdict } from "./types.js";

export function gradeMcq(question: McqQuestion, answer: Answer): Verdict {
  if (!("optionIds" in answer) || !Array.isArray(answer.optionIds))
    return "invalid";

  const submitted = new Set(answer.optionIds);
  if (submitted.size === 0) return "invalid";
  if (submitted.size !== answer.optionIds.length) return "invalid"; // duplicate ids

  const known = new Set(question.options.map((option) => option.id));
  for (const id of submitted) if (!known.has(id)) return "invalid";

  const multiple = question.correct.length > 1;
  if (!multiple && submitted.size !== 1) return "invalid"; // single-answer questions take exactly one id

  const correct = new Set(question.correct);
  const same =
    submitted.size === correct.size &&
    [...submitted].every((id) => correct.has(id));
  return same ? "correct" : "incorrect";
}
