import { describe, expect, it } from "vitest";
import type { Question } from "@quizroom/schema";
import { grade, normalizeText, parseNumeric } from "../grading/index.js";

const prompt = { text: "?" };
const options = [
  { id: "a", text: "A" },
  { id: "b", text: "B" },
  { id: "c", text: "C" },
];

const single: Question = {
  id: "q",
  type: "mcq",
  prompt,
  options,
  correct: ["b"],
};
const multi: Question = {
  id: "q",
  type: "mcq",
  prompt,
  options,
  correct: ["a", "c"],
};
const tf: Question = { id: "q", type: "trueFalse", prompt, correct: true };
const text = (
  extra: Partial<Extract<Question, { type: "text" }>> = {},
): Question =>
  ({
    id: "q",
    type: "text",
    prompt,
    accepted: ["The Beatles"],
    judge: "auto",
    ...extra,
  }) as Question;
const num = (
  correct: number,
  tolerance?: { mode: "absolute" | "percent"; value: number },
): Question =>
  ({
    id: "q",
    type: "numeric",
    prompt,
    correct,
    ...(tolerance ? { tolerance } : {}),
  }) as Question;

describe("mcq", () => {
  it.each([
    [single, ["b"], "correct"],
    [single, ["a"], "incorrect"],
    [single, ["a", "b"], "invalid"],
    [single, [], "invalid"],
    [single, ["zzz"], "invalid"],
    [single, ["b", "b"], "invalid"],
    [multi, ["c", "a"], "correct"],
    [multi, ["a"], "incorrect"],
    [multi, ["a", "b", "c"], "incorrect"],
    [multi, ["a", "a"], "invalid"],
  ] as const)("%#", (question, optionIds, expected) => {
    expect(grade(question, { optionIds: [...optionIds] })).toBe(expected);
  });
});

describe("trueFalse", () => {
  it("grades booleans", () => {
    expect(grade(tf, { value: true })).toBe("correct");
    expect(grade(tf, { value: false })).toBe("incorrect");
  });
  it("rejects non-booleans", () => {
    expect(grade(tf, { value: "true" })).toBe("invalid");
    expect(grade(tf, { value: 1 })).toBe("invalid");
  });
});

describe("parseNumeric", () => {
  it.each([
    ["3.5", 3.5],
    ["3,5", 3.5],
    ["-3,5", -3.5],
    [" 42 ", 42],
    ["1 000", 1000],
    ["1_000", 1000],
    ["1,234", 1234],
    ["1,234.5", 1234.5],
    ["1.234,5", 1234.5],
    ["1,234,567", 1234567],
    ["1,23,456", 123456],
    ["1.234.567", 1234567],
    ["1e3", 1000],
    [".5", 0.5],
    ["5.", 5],
    ["+5", 5],
    ["3,50", 3.5],
  ])("%s → %d", (input, expected) => {
    expect(parseNumeric(input)).toBe(expected);
  });

  it.each(["", "  ", "abc", "--5", "1,2,3.4,5", "0x10", "Infinity", "12abc"])(
    "rejects %j",
    (input) => {
      expect(parseNumeric(input)).toBeNull();
    },
  );

  it("passes finite numbers through and rejects NaN and Infinity", () => {
    expect(parseNumeric(7)).toBe(7);
    expect(parseNumeric(Number.NaN)).toBeNull();
    expect(parseNumeric(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("numeric", () => {
  it("is exact without a tolerance, forgiving float noise", () => {
    expect(grade(num(0.3), { value: 0.1 + 0.2 })).toBe("correct");
    expect(grade(num(10), { value: "10,0" })).toBe("correct");
    expect(grade(num(10), { value: 10.1 })).toBe("incorrect");
  });
  it("applies percent tolerance, inclusive at the boundary", () => {
    const q = num(100, { mode: "percent", value: 5 });
    expect(grade(q, { value: 95 })).toBe("correct");
    expect(grade(q, { value: 105 })).toBe("correct");
    expect(grade(q, { value: 94.9 })).toBe("incorrect");
  });
  it("applies absolute tolerance", () => {
    const q = num(10, { mode: "absolute", value: 0.5 });
    expect(grade(q, { value: 10.5 })).toBe("correct");
    expect(grade(q, { value: 10.51 })).toBe("incorrect");
  });
  it("treats a percent tolerance on zero as exact", () => {
    const q = num(0, { mode: "percent", value: 50 });
    expect(grade(q, { value: 0 })).toBe("correct");
    expect(grade(q, { value: 0.1 })).toBe("incorrect");
  });
  it("rejects unparseable and boolean answers", () => {
    expect(grade(num(1), { value: "abc" })).toBe("invalid");
    expect(grade(num(1), { value: true })).toBe("invalid");
  });
});

describe("normalizeText", () => {
  it("applies every default", () => {
    expect(normalizeText("  The   U.S.A.!  ")).toBe("usa");
  });
  it("respects switches", () => {
    expect(normalizeText("The Beatles", { ignoreCase: false })).toBe("Beatles");
    expect(normalizeText("U.S.A.", { ignorePunctuation: false })).toBe(
      "u.s.a.",
    );
    expect(normalizeText("red  car", { ignoreWhitespace: false })).toBe(
      "red  car",
    );
    expect(normalizeText("The Beatles", { ignoreArticles: false })).toBe(
      "the beatles",
    );
  });
  it("does not strip a lone article", () => {
    expect(normalizeText("A")).toBe("a");
  });
});

describe("text", () => {
  it.each([
    ["The Beatles", "correct"],
    ["beatles", "correct"],
    ["  THE   beatles! ", "correct"],
    ["Beatles.", "correct"],
    ["Rolling Stones", "incorrect"],
    ["???", "incorrect"],
    ["", "invalid"],
    ["   ", "invalid"],
  ])("%j → %s", (submitted, expected) => {
    expect(grade(text(), { text: submitted })).toBe(expected);
  });

  it("honours match overrides", () => {
    const strict = text({ match: { ignoreCase: false } });
    expect(grade(strict, { text: "beatles" })).toBe("incorrect");
    expect(grade(strict, { text: "Beatles" })).toBe("correct");
  });
  it("checks every accepted answer", () => {
    const q = text({ accepted: ["Paris", "City of Light"] });
    expect(grade(q, { text: "city of light" })).toBe("correct");
  });
  it("leaves host-judged answers pending, but still rejects empty ones", () => {
    const q = text({ judge: "host" });
    expect(grade(q, { text: "anything" })).toBe("pending");
    expect(grade(q, { text: " " })).toBe("invalid");
  });
  it("never matches an accepted answer that normalises to nothing", () => {
    const q = text({ accepted: ["..."] });
    expect(grade(q, { text: "???" })).toBe("incorrect");
  });
});

describe("wrong answer shape for the question type", () => {
  it("is invalid, never incorrect", () => {
    expect(grade(single, { text: "b" })).toBe("invalid");
    expect(grade(text(), { optionIds: ["a"] })).toBe("invalid");
    expect(grade(tf, { optionIds: ["a"] })).toBe("invalid");
    expect(grade(num(1), { text: "1" })).toBe("invalid");
  });
});
