import { z } from "zod";
import { MAX_QUIZ_BYTES, validateQuiz } from "./validate.js";
import { migrateQuiz } from "./migrate.js";
import { resolveQuiz } from "./resolve.js";
import type { Quiz } from "./quiz.js";

export type ExportOptions = {
  /** Resolve inheritance: no `defaults` blocks, every question carries its full `settings`. */
  flatten?: boolean;
};

export function exportQuiz(quiz: Quiz, options: ExportOptions = {}): string {
  const result = validateQuiz(quiz);
  if (!result.success) throw result.error;
  const output = options.flatten ? resolveQuiz(result.data) : result.data;
  return `${JSON.stringify(output, null, 2)}\n`;
}

export function importQuiz(source: string): Quiz {
  if (new TextEncoder().encode(source).byteLength > MAX_QUIZ_BYTES)
    throw new Error("Quiz file exceeds 1 MB limit");
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch (error) {
    throw new Error("Quiz file is not valid JSON", { cause: error });
  }
  return migrateQuiz(value);
}

export type ImportIssue = { path: (string | number)[]; message: string };
export type ImportResult =
  { ok: true; quiz: Quiz } | { ok: false; issues: ImportIssue[] };

/** Non-throwing wrapper around importQuiz, for HTTP routes and the editor UI. */
export function parseQuizFile(source: string): ImportResult {
  try {
    return { ok: true, quiz: importQuiz(source) };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return {
        ok: false,
        issues: error.issues.map((issue) => ({
          path: issue.path.map((part) =>
            typeof part === "symbol" ? String(part) : part,
          ),
          message: issue.message,
        })),
      };
    }
    return {
      ok: false,
      issues: [
        {
          path: [],
          message: error instanceof Error ? error.message : "Unknown error",
        },
      ],
    };
  }
}
