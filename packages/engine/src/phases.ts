import type { QuestionRun, Session } from "@quizroom/schema";

export function isLiveQuestion(
  session: Session,
): session is Session & { questionRun: QuestionRun } {
  return session.phase === "running" && session.questionRun !== null;
}

export function isQuestionAcceptingInput(run: QuestionRun): boolean {
  return run.phase === "open";
}

export function questionDurationMs(timeLimitSec: number): number {
  return Math.max(0, timeLimitSec) * 1000;
}
