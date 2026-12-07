import type { Question } from "@quizroom/schema";
import { gradeMcq } from "./mcq.js";
import { gradeNumeric } from "./numeric.js";
import { gradeText } from "./text.js";
import { gradeTrueFalse } from "./trueFalse.js";
import type { Answer, Verdict } from "./types.js";

export function grade(question: Question, answer: Answer): Verdict {
  switch (question.type) {
    case "mcq":
      return gradeMcq(question, answer);
    case "trueFalse":
      return gradeTrueFalse(question, answer);
    case "numeric":
      return gradeNumeric(question, answer);
    case "text":
      return gradeText(question, answer);
  }
}

export type { Answer, Verdict } from "./types.js";
export { normalizeText } from "./normalize.js";
export type { MatchOptions } from "./normalize.js";
export { parseNumeric, withinTolerance } from "./numeric.js";
