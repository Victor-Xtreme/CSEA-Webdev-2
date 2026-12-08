import type { PlayerId } from "@quizroom/schema";

export function canBuzz(
  playerId: PlayerId,
  eligible: readonly PlayerId[],
  lockedOut: readonly PlayerId[],
  connected: boolean,
): boolean {
  return (
    connected && eligible.includes(playerId) && !lockedOut.includes(playerId)
  );
}

export function buzzDeadline(
  now: number,
  windowMs: number,
  hardDeadline: number | null,
): number {
  const soft = now + windowMs;
  return hardDeadline === null ? soft : Math.min(soft, hardDeadline);
}
