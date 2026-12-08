import type { PlayerId, ResolvedQuestion, Session } from "@quizroom/schema";

export function eligibleHintVoters(session: Session): PlayerId[] {
  const run = session.questionRun;
  if (!run) return [];
  const active = run.eligiblePlayerIds.filter(
    (id) => session.players[id]?.connected,
  );
  if (run.phase !== "open") return [];
  if (run.segmentPhase === "turn")
    return run.currentPlayerId && active.includes(run.currentPlayerId)
      ? [run.currentPlayerId]
      : [];
  if (run.segmentPhase === "buzzing" || run.segmentPhase === "buzzClaiming")
    return active.filter((id) => !(run.lockedOutPlayerIds ?? []).includes(id));
  if (run.segmentPhase === "buzzAnswering")
    return run.currentPlayerId ? [run.currentPlayerId] : [];
  if (run.segmentPhase === "answering")
    return active.filter((id) => !run.attempts[id]);
  return [];
}

export function hintThreshold(
  eligibleCount: number,
  ratio: number,
  minVotes: number,
): number {
  if (eligibleCount <= 0) return 0;
  return Math.min(
    eligibleCount,
    Math.max(minVotes, Math.ceil(ratio * eligibleCount)),
  );
}

export function voteForHint(
  session: Session,
  question: ResolvedQuestion,
  playerId: PlayerId,
  index: number,
): boolean {
  const run = session.questionRun;
  if (
    !run ||
    !question.hints ||
    index !== run.revealedHintIndexes.length ||
    index < 0 ||
    index >= question.hints.length
  )
    return false;
  if (!eligibleHintVoters(session).includes(playerId)) return false;
  const votes = (run.hintVotes[index] ??= []);
  if (votes.includes(playerId)) return false;
  votes.push(playerId);
  const settings = question.settings.hintVoting;
  if (
    votes.length >=
    hintThreshold(
      eligibleHintVoters(session).length,
      settings.ratio,
      settings.minVotes,
    )
  )
    revealHint(run, index);
  return true;
}

export function revealHint(
  run: NonNullable<Session["questionRun"]>,
  index: number,
): boolean {
  if (index !== run.revealedHintIndexes.length) return false;
  run.revealedHintIndexes.push(index);
  delete run.hintVotes[index];
  return true;
}
