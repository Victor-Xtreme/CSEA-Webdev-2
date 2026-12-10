import { describe, expect, it } from "vitest";
import { validateQuiz } from "@quizroom/schema";
import { starterQuiz } from "./HostDashboard.js";
import { changeRoundSegment, newEveryoneRound, newQuestion } from "./QuizBuilder.js";

describe("visual quiz builder defaults", () => {
  it("creates a valid starter quiz", () => {
    expect(validateQuiz(starterQuiz()).success).toBe(true);
  });

  it("creates valid questions for each supported answer format", () => {
    const questionTypes = ["trueFalse", "mcq", "text", "numeric"] as const;
    for (const type of questionTypes) {
      const quiz = starterQuiz();
      quiz.rounds[0]!.questions = [newQuestion(type)];
      expect(validateQuiz(quiz).success).toBe(true);
    }
  });

  it("creates an everyone round with one valid question", () => {
    const quiz = starterQuiz();
    quiz.rounds = [newEveryoneRound()];
    expect(validateQuiz(quiz).success).toBe(true);
  });

  it("creates valid buzzer and round-robin round settings", () => {
    for (const segment of ["everyone", "roundRobin", "buzzer"] as const) {
      const quiz = starterQuiz();
      quiz.rounds = [changeRoundSegment(newEveryoneRound(), segment)];
      if (segment === "buzzer") quiz.rounds[0] = { ...quiz.rounds[0]!, tiebreak: true };
      expect(validateQuiz(quiz).success).toBe(true);
    }
  });
});
