import type { Quiz } from "./quiz.js";
import { validateQuiz } from "./validate.js";

export function migrateQuiz(input: unknown): Quiz {
  if (!input || typeof input !== "object" || !("schemaVersion" in input)) {
    throw new Error("Quiz is missing required schemaVersion");
  }
  const version = (input as { schemaVersion?: unknown }).schemaVersion;
  if (version !== 1) throw new Error(`Unsupported quiz schemaVersion: ${String(version)}`);
  const result = validateQuiz(input);
  if (!result.success) throw result.error;
  return result.data;
}
