import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateQuiz } from "../src/quiz/validate.js";

const example = () =>
  JSON.parse(
    readFileSync(
      new URL("../fixtures/valid/example.json", import.meta.url),
      "utf8",
    ),
  );

function issuePaths(input: unknown) {
  const result = validateQuiz(input);
  expect(result.success).toBe(false);
  return result.success ? [] : result.error.issues.map((i) => i.path);
}

describe("validateQuiz", () => {
  it("accepts the example quiz", () => {
    const result = validateQuiz(example());
    if (!result.success) console.log(result.error.issues);
    expect(result.success).toBe(true);
  });

  it("rejects a duplicate question id at the second occurrence", () => {
    const q = example();
    q.rounds[1].questions[0].id = "q1";
    expect(issuePaths(q)).toContainEqual(["rounds", 1, "questions", 0, "id"]);
  });

  it("rejects a correct id that is not an option", () => {
    const q = example();
    q.rounds[0].questions[0].correct = ["zzz"];
    expect(issuePaths(q)).toContainEqual([
      "rounds",
      0,
      "questions",
      0,
      "correct",
      0,
    ]);
  });

  it("rejects a tiebreak round that is not a buzzer round", () => {
    const q = example();
    q.rounds[0].tiebreak = true;
    expect(issuePaths(q)).toContainEqual(["rounds", 0, "tiebreak"]);
  });

  it("rejects increasing rank multipliers", () => {
    const q = example();
    q.rounds[0].defaults.scoring.speed.multipliers = [0.5, 1];
    expect(issuePaths(q)).toContainEqual([
      "rounds",
      0,
      "defaults",
      "scoring",
      "speed",
      "multipliers",
    ]);
  });

  it("rejects a blank accepted answer", () => {
    const q = example();
    q.rounds[0].questions.push({
      id: "q9",
      type: "text",
      prompt: { text: "x" },
      accepted: ["  "],
    });
    expect(issuePaths(q)).toContainEqual([
      "rounds",
      0,
      "questions",
      1,
      "accepted",
    ]);
  });

  it("rejects an unknown schemaVersion", () => {
    const q = example();
    q.schemaVersion = 2;
    expect(issuePaths(q)).toContainEqual(["schemaVersion"]);
  });

  it.each([null, 42, "text", [], {}])(
    "fails without throwing on garbage: %j",
    (input) => {
      expect(validateQuiz(input).success).toBe(false);
    },
  );
});
