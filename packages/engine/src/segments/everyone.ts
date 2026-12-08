import type { PlayerId } from "@quizroom/schema";

export function everyoneFinished(
  eligible: readonly PlayerId[],
  answered: Readonly<Record<string, unknown>>,
  closeWhenAllAnswered: boolean,
): boolean {
  return (
    closeWhenAllAnswered && eligible.every((id) => Object.hasOwn(answered, id))
  );
}
