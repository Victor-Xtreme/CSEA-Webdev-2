import type { PlayerId } from "@quizroom/schema";
import { leaderboard } from "./scoring/leaderboard.js";
import type { LedgerLike } from "./scoring/ledger.js";

export function tiedLeaders(
  ledger: readonly LedgerLike[],
  playerIds: readonly PlayerId[],
  allowNegativeTotal = true,
): PlayerId[] {
  const rows = leaderboard(ledger, playerIds, allowNegativeTotal);
  if (rows.length < 2) return [];
  return rows
    .filter((row) => row.total === rows[0]!.total)
    .map((row) => row.playerId);
}

export function eligibleTiebreakPlayers(
  tied: readonly PlayerId[],
  connected: readonly PlayerId[],
): PlayerId[] {
  const online = new Set(connected);
  return tied.filter((id) => online.has(id));
}
