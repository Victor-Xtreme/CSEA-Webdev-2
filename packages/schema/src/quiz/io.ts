import { MAX_QUIZ_BYTES, validateQuiz } from "./validate.js";
import { migrateQuiz } from "./migrate.js";
import type { Quiz } from "./quiz.js";

export function exportQuiz(quiz: Quiz): string {
  const result = validateQuiz(quiz);
  if (!result.success) throw result.error;
  return `${JSON.stringify(result.data, null, 2)}\n`;
}

export function importQuiz(source: string): Quiz {
  if (new TextEncoder().encode(source).byteLength > MAX_QUIZ_BYTES) throw new Error("Quiz file exceeds 1 MB limit");
  let value: unknown;
  try { value = JSON.parse(source); }
  catch (error) { throw new Error("Quiz file is not valid JSON", { cause: error }); }
  return migrateQuiz(value);
}
