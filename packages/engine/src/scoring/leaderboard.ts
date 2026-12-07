import { sumByPlayer, type LedgerLike } from "./ledger.js";

export type LeaderboardRow = { playerId: string; total: number; rank: number };

/**
 * Ranked totals for the given players.
 * - `playerIds` is in join order and is the tie-break for equal totals, so the order is stable.
 * - Every listed player appears, even with no entries (total 0). Ledger entries for players not listed are ignored.
 * - Equal totals share a rank and the next rank is skipped (1, 1, 3).
 * - With allowNegativeTotal false, the summed total is floored at 0.
 */
export function leaderboard(
  ledger: readonly LedgerLike[],
  playerIds: readonly string[],
  allowNegativeTotal = true,
): LeaderboardRow[] {
  const sums = sumByPlayer(ledger);
  const rows = playerIds.map((playerId) => {
    const raw = sums.get(playerId) ?? 0;
    return { playerId, total: allowNegativeTotal ? raw : Math.max(0, raw) };
  });
  rows.sort((a, b) => b.total - a.total); // Array.prototype.sort is stable

  let rank = 0;
  return rows.map((row, i) => {
    if (i === 0 || row.total !== rows[i - 1]!.total) rank = i + 1;
    return { ...row, rank };
  });
}