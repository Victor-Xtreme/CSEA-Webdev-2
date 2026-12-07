import type { Question } from "@quizroom/schema";

// NOTE: if the schema package already defines the player-answer type (protocol/client-messages),
// import it from there instead and delete this one. The shape must stay the same.
export type Answer =
  | { optionIds: string[] }
  | { text: string }
  | { value: number | string | boolean };

/**
 * "invalid" means the answer is malformed for this question (wrong shape, unknown option id,
 * unparseable number, empty text). The server rejects it with INVALID_ANSWER: it is not scored,
 * not penalised, and does not use up the player's one submission.
 * "pending" means a host must judge it.
 */
export type Verdict = "correct" | "incorrect" | "pending" | "invalid";

export type McqQuestion = Extract<Question, { type: "mcq" }>;
export type TrueFalseQuestion = Extract<Question, { type: "trueFalse" }>;
export type TextQuestion = Extract<Question, { type: "text" }>;
export type NumericQuestion = Extract<Question, { type: "numeric" }>;
