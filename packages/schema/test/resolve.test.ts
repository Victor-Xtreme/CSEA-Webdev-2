import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Quiz } from "../src/quiz/quiz.js";
import { BUILT_IN, resolveQuiz } from "../src/quiz/resolve.js";

const example = (): Quiz =>
  JSON.parse(
    readFileSync(
      new URL("../fixtures/valid/example.json", import.meta.url),
      "utf8",
    ),
  ) as Quiz;

const settingsOf = (
  quiz: ReturnType<typeof resolveQuiz>,
  ri: number,
  qi: number,
) => quiz.rounds[ri]!.questions[qi]!.settings;

describe("resolveQuiz", () => {
  it("uses built-ins when nothing is set", () => {
    const q = {
      schemaVersion: 1,
      title: "t",
      rounds: [
        {
          id: "r",
          title: "r",
          segment: "everyone",
          closeWhenAllAnswered: true,
          questions: [
            {
              id: "q",
              type: "trueFalse",
              prompt: { text: "x" },
              correct: true,
            },
          ],
        },
      ],
    };
    expect(settingsOf(resolveQuiz(q as never), 0, 0)).toEqual(BUILT_IN);
  });

  it("resolves the example: round, quiz and built-in layers", () => {
    const out = resolveQuiz(example());
    expect(settingsOf(out, 0, 0)).toEqual({
      timeLimitSec: 20,
      shuffleOptions: true,
      scoring: {
        correct: 10,
        incorrect: 0,
        noAnswer: 0,
        speed: { mode: "rank", multipliers: [1, 0.8, 0.6], rest: 0.5 },
        onPass: undefined,
      },
      hintVoting: { ratio: 0.33, minVotes: 2 },
    });
    expect(settingsOf(out, 1, 0).scoring).toMatchObject({
      correct: 10,
      incorrect: -5,
      speed: { mode: "none" },
      onPass: {
        correctDelta: -3,
        incorrectDelta: 2,
        minCorrect: 1,
        maxIncorrect: 0,
      },
    });
  });

  const cases: [
    string,
    (q: Quiz) => void,
    (s: ReturnType<typeof settingsOf>) => void,
  ][] = [
    [
      "question overrides round",
      (q) => {
        q.rounds[0]!.questions[0]!.settings = { timeLimitSec: 5 };
      },
      (s) => expect(s.timeLimitSec).toBe(5),
    ],
    [
      "overriding one scoring field keeps the others",
      (q) => {
        q.rounds[0]!.questions[0]!.settings = { scoring: { correct: 50 } };
      },
      (s) =>
        expect(s.scoring).toMatchObject({
          correct: 50,
          incorrect: 0,
          noAnswer: 0,
        }),
    ],
    [
      "overriding one scoring field keeps the inherited speed",
      (q) => {
        q.rounds[0]!.questions[0]!.settings = { scoring: { correct: 50 } };
      },
      (s) => expect(s.scoring.speed).toMatchObject({ mode: "rank", rest: 0.5 }),
    ],
    [
      "speed union is replaced wholesale, not merged",
      (q) => {
        q.rounds[0]!.questions[0]!.settings = {
          scoring: { speed: { mode: "timeDecay", minFraction: 0.5 } },
        };
      },
      (s) =>
        expect(s.scoring.speed).toEqual({
          mode: "timeDecay",
          minFraction: 0.5,
        }),
    ],
    [
      "speed arrays replace, never concatenate",
      (q) => {
        q.rounds[0]!.defaults!.scoring!.speed = {
          mode: "rank",
          multipliers: [1],
          rest: 0.1,
        };
      },
      (s) =>
        expect(s.scoring.speed).toEqual({
          mode: "rank",
          multipliers: [1],
          rest: 0.1,
        }),
    ],
    [
      "hintVoting merges field by field",
      (q) => {
        q.rounds[0]!.questions[0]!.settings = { hintVoting: { minVotes: 3 } };
      },
      (s) => expect(s.hintVoting).toEqual({ ratio: 0.33, minVotes: 3 }),
    ],
    [
      "shuffleOptions false at question level beats quiz true",
      (q) => {
        q.rounds[0]!.questions[0]!.settings = { shuffleOptions: false };
      },
      (s) => expect(s.shuffleOptions).toBe(false),
    ],
    [
      "a zero is an override, not a missing value",
      (q) => {
        q.rounds[0]!.questions[0]!.settings = { scoring: { correct: 0 } };
      },
      (s) => expect(s.scoring.correct).toBe(0),
    ],
  ];

  it.each(cases)("%s", (_name, mutate, check) => {
    const q = example();
    mutate(q);
    check(settingsOf(resolveQuiz(q), 0, 0));
  });

  it("merges onPass field by field across layers", () => {
    const q = example();
    q.defaults!.scoring!.onPass = {
      correctDelta: -1,
      incorrectDelta: 1,
      minCorrect: 2,
    };
    expect(settingsOf(resolveQuiz(q), 1, 0).scoring.onPass).toEqual({
      correctDelta: -3,
      incorrectDelta: 2,
      minCorrect: 1,
      maxIncorrect: 0,
    });
    expect(settingsOf(resolveQuiz(q), 0, 0).scoring.onPass).toEqual({
      correctDelta: -1,
      incorrectDelta: 1,
      minCorrect: 2,
    });
  });

  it("strips defaults and per-question overrides from the output", () => {
    const out = resolveQuiz(example());
    expect(out).not.toHaveProperty("defaults");
    expect(out.rounds[0]).not.toHaveProperty("defaults");
  });

  it("does not mutate its input or share references with it", () => {
    const q = example();
    const before = structuredClone(q);
    const out = resolveQuiz(q);
    expect(q).toEqual(before);
    out.rounds[0]!.questions[0]!.prompt.text = "changed";
    expect(q.rounds[0]!.questions[0]!.prompt.text).toBe(
      "Which planet is the largest?",
    );
  });
});
