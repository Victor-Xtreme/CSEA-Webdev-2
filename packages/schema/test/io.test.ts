import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exportQuiz, importQuiz, parseQuizFile } from "../src/quiz/io.js";
import { resolveQuiz } from "../src/quiz/resolve.js";
import { MAX_QUIZ_BYTES } from "../src/quiz/validate.js";

const raw = () =>
  readFileSync(
    new URL("../fixtures/valid/example.json", import.meta.url),
    "utf8",
  );

describe("export and import", () => {
  it("is byte-stable: export → import → export", () => {
    const first = exportQuiz(importQuiz(raw()));
    const second = exportQuiz(importQuiz(first));
    expect(second).toBe(first);
  });

  it("flattened export re-imports and resolves to the same quiz", () => {
    const quiz = importQuiz(raw());
    const flat = exportQuiz(quiz, { flatten: true });
    const reimported = importQuiz(flat);
    expect(reimported).not.toHaveProperty("defaults");
    expect(resolveQuiz(reimported)).toEqual(resolveQuiz(quiz));
  });

  it("flattened export is itself byte-stable", () => {
    const flat = exportQuiz(importQuiz(raw()), { flatten: true });
    expect(exportQuiz(importQuiz(flat), { flatten: true })).toBe(flat);
  });
});

describe("parseQuizFile never throws", () => {
  it.each([
    ["not json", "{nope"],
    ["empty", ""],
    ["a number", "42"],
    ["null", "null"],
    ["an array", "[]"],
    ["missing version", "{}"],
    [
      "future version",
      JSON.stringify({ ...JSON.parse(raw()), schemaVersion: 2 }),
    ],
    ["oversize", " ".repeat(MAX_QUIZ_BYTES + 1)],
  ])("%s", (_name, source) => {
    const result = parseQuizFile(source);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.length).toBeGreaterThan(0);
  });

  it("reports the JSON path of an unknown question type", () => {
    const q = JSON.parse(raw());
    q.rounds[0].questions[0].type = "essay";
    const result = parseQuizFile(JSON.stringify(q));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(
        result.issues.some((i) =>
          i.path.join(".").startsWith("rounds.0.questions.0"),
        ),
      ).toBe(true);
    }
  });

  it("rejects unknown fields", () => {
    const q = JSON.parse(raw());
    q.rounds[0].questions[0].unit = "km/s";
    expect(parseQuizFile(JSON.stringify(q)).ok).toBe(false);
  });
});
