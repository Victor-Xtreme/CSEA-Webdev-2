import type { PlayerId } from "@quizroom/schema";

export function remainingTurnPlayers(
  eligible: readonly PlayerId[],
  served: readonly PlayerId[],
  connected: Readonly<Record<string, { connected: boolean }>>,
): PlayerId[] {
  return eligible.filter(
    (id) => connected[id]?.connected && !served.includes(id),
  );
}

export function mayPass(
  mode: readonly ("random" | "selected")[],
  selected: boolean,
): boolean {
  return selected ? mode.includes("selected") : mode.includes("random");
}
