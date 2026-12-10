import type { QuestionRun, Session } from "@quizroom/schema";

/**
 * A question with an image opens this long after it is shown, so the image can load before the clock starts.
 * It is expressed as `openedAt` being in the future: the content is visible, answers are refused until then,
 * and every deadline is measured from `openedAt`.
 */
export const IMAGE_PREPARE_MS = 3000;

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
