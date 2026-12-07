/** The fields the ledger functions need. The full LedgerEntry type satisfies this. */
export type LedgerLike = {
  playerId: string;
  questionId: string | null; // null for manual host adjustments
  attemptId?: string;
  points: number;
  voided: boolean;
};

/**
 * Totals are derived, never stored: a player's total is the sum of their non-voided entries.
 * All functions return new arrays and leave unchanged entries as the same objects.
 */
export function appendEntries<E extends LedgerLike>(ledger: readonly E[], ...entries: E[]): E[] {
  return [...ledger, ...entries];
}

/** Cancel: void every entry for a question. Manual adjustments (questionId null) are never touched. */
export function voidQuestion<E extends LedgerLike>(ledger: readonly E[], questionId: string): E[] {
  return ledger.map((entry) => (entry.questionId === questionId && !entry.voided ? { ...entry, voided: true } : entry));
}

/** Host override of a verdict: void the entries an attempt produced, then append the corrected ones. */
export function voidAttempt<E extends LedgerLike>(ledger: readonly E[], attemptId: string): E[] {
  return ledger.map((entry) => (entry.attemptId === attemptId && !entry.voided ? { ...entry, voided: true } : entry));
}

export function sumByPlayer(ledger: readonly LedgerLike[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const entry of ledger) {
    if (entry.voided) continue;
    totals.set(entry.playerId, (totals.get(entry.playerId) ?? 0) + entry.points);
  }
  return totals;
}