import { describe, expect, it } from "vitest";
import { validateQuiz } from "@quizroom/schema";
import { parseQuizDraft, starterQuiz } from "./HostDashboard.js";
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

  it("keeps the selected answer reveal policy when changing a round segment", () => {
    const round = newEveryoneRound();
    round.revealAnswers = "endOfQuiz";
    const buzzer = changeRoundSegment(round, "buzzer");

    expect(buzzer.revealAnswers).toBe("endOfQuiz");
    expect(validateQuiz({ ...starterQuiz(), rounds: [buzzer] }).success).toBe(true);
  });
});

describe("quiz draft validation", () => {
  it("keeps a structurally editable quiz available while a field is invalid", () => {
    const quiz = starterQuiz();
    quiz.defaults!.timeLimitSec = 0;

    const result = parseQuizDraft(JSON.stringify(quiz));

    expect(result.valid).toBe(false);
    expect(result.quiz?.defaults?.timeLimitSec).toBe(0);
    expect(result.errors?.some((error) => error.includes("timeLimitSec"))).toBe(true);
  });

  it("reports an empty draft without throwing or treating it as a valid quiz", () => {
    const result = parseQuizDraft("");

    expect(result.valid).toBe(false);
    expect(result.quiz).toBeUndefined();
    expect(result.errors).toHaveLength(1);
  });
});
