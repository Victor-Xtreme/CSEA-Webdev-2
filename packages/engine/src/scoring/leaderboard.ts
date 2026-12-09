import { sumByPlayer, type LedgerLike } from "./ledger.js";

export type LeaderboardRow = { playerId: string; total: number; rank: number };

/**
 * Ranked totals for the given players.
 * - A total is the plain sum of the player's non-voided ledger entries. There is no floor: it can go negative.
 * - `playerIds` is in join order and is the tie-break for equal totals, so the order is stable.
 * - Every listed player appears, even with no entries (total 0). Ledger entries for players not listed are ignored.
 * - Equal totals share a rank and the next rank is skipped (1, 1, 3).
 */
export function leaderboard(ledger: readonly LedgerLike[], playerIds: readonly string[]): LeaderboardRow[] {
  const sums = sumByPlayer(ledger);
  const rows = playerIds.map((playerId) => ({ playerId, total: sums.get(playerId) ?? 0 }));
  rows.sort((a, b) => b.total - a.total); // Array.prototype.sort is stable

  let rank = 0;
  return rows.map((row, i) => {
    if (i === 0 || row.total !== rows[i - 1]!.total) rank = i + 1;
    return { ...row, rank };
  });
}
