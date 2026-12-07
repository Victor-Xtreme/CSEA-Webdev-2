import type { Answer, NumericQuestion, Verdict } from "./types.js";

/**
 * Parses what a player typed into a number, or returns null if it is not a number.
 * Separator policy (documented because it is a heuristic):
 * - Both "." and "," present: whichever comes last is the decimal mark, the other is a thousands mark.
 * - Only ",": several commas are thousands marks ("1,234,567", "1,23,456");
 *   one comma followed by exactly 3 digits is a thousands mark ("1,234");
 *   one comma otherwise is a decimal mark ("3,5").
 * - Only ".": several dots are thousands marks ("1.234.567"); one dot is a decimal mark.
 * Spaces, non-breaking spaces, underscores and apostrophes are ignored.
 */
export function parseNumeric(input: number | string): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;

  let s = input.trim().replace(/[\s\u00a0_']/g, "");
  if (s === "") return null;

  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    const decimal = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
    const thousands = decimal === "," ? "." : ",";
    s = s.split(thousands).join("");
    if (s.split(decimal).length > 2) return null;
    s = s.replace(decimal, ".");
  } else if (hasComma) {
    const parts = s.split(",");
    if (parts.length > 2) s = parts.join("");
    else
      s = parts[1]!.length === 3 ? parts.join("") : `${parts[0]}.${parts[1]}`;
  } else if (hasDot) {
    const parts = s.split(".");
    if (parts.length > 2) s = parts.join("");
  }

  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const EPSILON = 1e-9; // forgives floating-point noise only

export function withinTolerance(
  actual: number,
  expected: number,
  tolerance?: NumericQuestion["tolerance"],
): boolean {
  const allowed = !tolerance
    ? 0
    : tolerance.mode === "absolute"
      ? tolerance.value
      : (Math.abs(expected) * tolerance.value) / 100; // a percent tolerance on 0 means exact
  return (
    Math.abs(actual - expected) <=
    allowed + EPSILON * Math.max(1, Math.abs(expected))
  );
}

export function gradeNumeric(
  question: NumericQuestion,
  answer: Answer,
): Verdict {
  if (!("value" in answer) || typeof answer.value === "boolean")
    return "invalid";
  const parsed = parseNumeric(answer.value);
  if (parsed === null) return "invalid";
  return withinTolerance(parsed, question.correct, question.tolerance)
    ? "correct"
    : "incorrect";
}
