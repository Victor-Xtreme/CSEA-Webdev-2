import type { PlayerId } from "@quizroom/schema";
import { leaderboard } from "./scoring/leaderboard.js";
import type { LedgerLike } from "./scoring/ledger.js";

export function tiedLeaders(
  ledger: readonly LedgerLike[],
  playerIds: readonly PlayerId[],
): PlayerId[] {
  const rows = leaderboard(ledger, playerIds);
  if (rows.length < 2) return [];
  return rows
    .filter((row) => row.total === rows[0]!.total)
    .map((row) => row.playerId);
}
