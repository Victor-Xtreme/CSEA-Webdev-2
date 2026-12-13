import type {
  PlayerId,
  PublicView,
  PrivatePlayerView,
  HostView,
  RevealView,
  Session,
} from "@quizroom/schema";
import { leaderboard } from "./scoring/leaderboard.js";
import { createSeededRandom, optionOrder, playerSeed } from "./shuffle.js";
import type { RandomSource } from "./command.js";
import { eligibleHintVoters, hintThreshold } from "./hints.js";
import { activePlayerIds, activePlayers } from "./players.js";
import { pointsAtDepth } from "./scoring/points.js";

export type ViewerRole = "host" | "player" | "spectator" | "display";
export type Projection =
  | { role: "host"; view: HostView }
  | { role: "player"; public: PublicView; private: PrivatePlayerView }
  | { role: "spectator" | "display"; view: PublicView };

function current(session: Session) {
  const round = session.quiz.rounds[session.currentRoundIndex];
  const question = round?.questions[session.currentQuestionIndex];
  return { round, question };
}

function hintProgress(
  session: Session,
  question: NonNullable<ReturnType<typeof current>["question"]>,
  run: NonNullable<Session["questionRun"]>,
): { total: number; votes: number; needed: number } {
  const total = question.hints?.length ?? 0;
  const next = run.revealedHintIndexes.length;
  if (next >= total) return { total, votes: 0, needed: 0 };
  const { ratio, minVotes } = question.settings.hintVoting;
  return {
    total,
    votes: run.hintVotes[next]?.length ?? 0,
    needed: hintThreshold(eligibleHintVoters(session).length, ratio, minVotes),
  };
}

function stakesAt(
  question: NonNullable<ReturnType<typeof current>["question"]>,
  passCount: number,
): { ifCorrect: number; ifIncorrect: number } {
  const { correct, incorrect } = pointsAtDepth(question.settings.scoring, passCount);
  return { ifCorrect: correct, ifIncorrect: incorrect };
}

function publicQuestion(session: Session): PublicView["question"] {
  const { round, question } = current(session);
  const run = session.questionRun;
  if (!round || !question || !run) return null;
  const content = {
    questionId: question.id,
    prompt: question.prompt,
    type: question.type,
    ...(question.type === "mcq"
      ? {
          options: question.options.map(({ id, text }) => ({ id, text })),
          multiple: question.correct.length > 1,
        }
      : {}),
    hints: (question.hints ?? []).flatMap((text, index) =>
      run.revealedHintIndexes.includes(index) ? [{ index, text }] : [],
    ),
  };
  return {
    phase: run.phase,
    segmentPhase: run.segmentPhase,
    index: session.currentQuestionIndex + 1,
    total: round.questions.length,
    segment: round.segment,
    tiebreak: Boolean(run.isTiebreak),
    stakes: stakesAt(question, run.passCount),
    turn:
      round.segment === "roundRobin" && run.currentPlayerId
        ? {
            playerId: run.currentPlayerId,
            passCount: run.passCount,
            maxPasses: round.turn.maxPasses,
            passTo: round.turn.passTo,
            allowCancel: round.turn.allowCancel,
            awaitingHostPass: Boolean(run.awaitingHostPass),
          }
        : null,
    buzz:
      round.segment === "buzzer"
        ? {
            claimedBy:
              run.segmentPhase === "buzzAnswering" ? run.currentPlayerId : null,
            lockedOut: run.lockedOutPlayerIds ?? [],
          }
        : null,
    hintProgress: hintProgress(session, question, run),
    content,
    openedAt: run.openedAt,
    deadlineAt: run.deadlineAt,
  };
}

export function projectPublic(session: Session): PublicView {
  const { round, question } = current(session);
  const rows = leaderboard(session.ledger, activePlayerIds(session));
  const run = session.questionRun;
  const view: PublicView = {
    sessionId: session.id,
    roomName: session.roomName,
    revision: session.revision,
    phase: session.phase,
    leaderboardVisible: session.quiz.showLeaderboard !== false,
    round: round
      ? {
          id: round.id,
          title: round.title,
          index: session.currentRoundIndex + 1,
          total: session.quiz.rounds.length,
        }
      : null,
    question: publicQuestion(session),
    players: activePlayers(session).map(({ id, displayName, connected }) => ({
        id,
        displayName,
        connected,
      })),
    answeredCount: run ? Object.keys(run.attempts).length : 0,
    eligibleCount: run?.eligiblePlayerIds.length ?? 0,
    answeredPlayerIds: run ? Object.keys(run.attempts) : [],
    leaderboard: session.quiz.showLeaderboard === false ? [] : rows.map((row) => ({
      playerId: row.playerId,
      displayName: session.players[row.playerId]?.displayName ?? "Player",
      points: row.total,
      rank: row.rank,
    })),
    revealedAnswers: (session.revealHistory ?? []).filter((item) => item.released).map((item) => item.view),
  };
  const currentAnswerReleased = run && (session.revealHistory ?? []).some((item) => item.view.questionId === run.questionId && item.released);
  if (run?.phase === "revealed" && question && currentAnswerReleased)
    view.revealedAnswer = displayAnswer(question);
  if (view.leaderboardVisible) {
    if (session.winnerPlayerId !== undefined)
      view.winnerPlayerId = session.winnerPlayerId;
    else if (run?.winnerPlayerId) view.winnerPlayerId = run.winnerPlayerId;
  }
  return view;
}

function displayAnswer(
  question: NonNullable<ReturnType<typeof current>["question"]>,
): string | string[] | boolean | number {
  if (question.type === "mcq")
    return question.correct.map((optionId) => question.options.find((option) => option.id === optionId)?.text ?? optionId);
  if (question.type === "text") return question.accepted[0]!;
  return question.correct;
}

function displaySubmittedAnswer(
  question: NonNullable<ReturnType<typeof current>["question"]> | undefined,
  answer: string | string[] | boolean | number,
): string | string[] | boolean | number {
  if (question?.type !== "mcq") return answer;
  const optionText = (id: string) => question.options.find((option) => option.id === id)?.text ?? id;
  return Array.isArray(answer) ? answer.map(optionText) : typeof answer === "string" ? optionText(answer) : answer;
}

export function projectPrivate(
  session: Session,
  playerId: PlayerId,
  random?: RandomSource,
): PrivatePlayerView {
  const run = session.questionRun;
  const { question, round } = current(session);
  const attempt = run?.attempts[playerId];
  const options = question?.type === "mcq" ? question.options : [];
  const votes = run?.hintVotes ?? {};
  const voteCounts: Record<string, number> = {};
  for (const [index, players] of Object.entries(votes))
    voteCounts[index] = players.length;
  const result: PrivatePlayerView = {
    playerId,
    submitted: Boolean(attempt),
    result: attempt?.result === "pending" || (attempt && (session.revealHistory ?? []).some((item) => item.view.questionId === run?.questionId && item.released))
      ? attempt.result
      : null,
    points: attempt && (attempt.result === "pending" || (session.revealHistory ?? []).some((item) => item.view.questionId === run?.questionId && item.released))
      ? attempt.points ?? null
      : null,
    canAnswer: Boolean(
      run &&
      session.phase === "running" &&
      run.eligiblePlayerIds.includes(playerId) &&
      !attempt &&
      ((run.phase === "open" && run.segmentPhase === "answering") ||
        (run.phase === "open" &&
          run.segmentPhase === "turn" &&
          run.currentPlayerId === playerId &&
          !run.awaitingHostPass) ||
        (run.phase === "open" &&
          run.segmentPhase === "buzzAnswering" &&
          run.currentPlayerId === playerId)),
    ),
    canBuzz: Boolean(
      run &&
      round?.segment === "buzzer" &&
      session.phase === "running" &&
      run.phase === "open" &&
      (run.segmentPhase === "buzzing" || run.segmentPhase === "buzzClaiming") &&
      run.eligiblePlayerIds.includes(playerId) &&
      session.players[playerId]?.connected &&
      !(run.lockedOutPlayerIds ?? []).includes(playerId) &&
      !run.buzzQueue.includes(playerId),
    ),
    canPass: Boolean(
      run &&
      round?.segment === "roundRobin" &&
      session.phase === "running" &&
      run.phase === "open" &&
      run.segmentPhase === "turn" &&
      run.currentPlayerId === playerId &&
      !run.awaitingHostPass &&
      (round.turn.maxPasses === -1 || run.passCount < round.turn.maxPasses) &&
      round.turn.passTo.length > 0,
    ),
    canCancelQuestion: Boolean(
      run &&
      round?.segment === "roundRobin" &&
      session.phase === "running" &&
      run.phase === "open" &&
      run.segmentPhase === "turn" &&
      run.currentPlayerId === playerId &&
      !run.awaitingHostPass &&
      round.turn.allowCancel,
    ),
    canVoteHint: Boolean(
      run &&
      eligibleHintVoters(session).includes(playerId) &&
      (question?.hints?.length ?? 0) > run.revealedHintIndexes.length &&
      !run.hintVotes[run.revealedHintIndexes.length]?.includes(playerId),
    ),
    revealedHintIndexes: run?.revealedHintIndexes ?? [],
    hintVoteCounts: voteCounts,
  };
  if (options.length && question?.settings.shuffleOptions)
    result.optionOrder = optionOrder(
      options,
      // Default: a stable per-player stream, so a reconnecting player sees the same order.
      random ?? createSeededRandom(playerSeed(question.id, playerId, session.id)),
    );
  if (round?.segment === "buzzer" && run)
    result.buzzPosition =
      run.buzzQueue.indexOf(playerId) >= 0
        ? run.buzzQueue.indexOf(playerId) + 1
        : null;
  if (round?.segment === "roundRobin" && run)
    result.isCurrentTurn = run.currentPlayerId === playerId;
  return result;
}

export function projectHost(session: Session): HostView {
  const publicView = projectPublic(session);
  const standings = leaderboard(session.ledger, activePlayerIds(session));
  const run = session.questionRun;
  return {
    public: publicView,
    leaderboard: standings.map((row) => ({
      playerId: row.playerId,
      displayName: session.players[row.playerId]?.displayName ?? "Player",
      points: row.total,
      rank: row.rank,
    })),
    voidedQuestionIds: [...new Set(session.ledger.filter((entry) => entry.kind === "void" && entry.questionId && !entry.voided).map((entry) => entry.questionId!))],
    session: {
      id: session.id,
      phase: session.phase,
      currentRoundIndex: session.currentRoundIndex,
      currentQuestionIndex: session.currentQuestionIndex,
      revision: session.revision,
      startedAt: session.startedAt,
      finishedAt: session.finishedAt,
      tieBreakStalemate: session.tieBreakStalemate ?? false,
      tieBreakEligiblePlayerIds: session.tieBreakEligiblePlayerIds ?? [],
      winnerPlayerId: session.winnerPlayerId ?? null,
    },
    players: Object.values(session.players).map((player) => ({
      ...player,
      kicked: (session.kickedPlayerIds ?? []).includes(player.id),
    })),
    answerHistory: (session.answerHistory ?? []).map((entry) => {
      const round = session.quiz.rounds.find((item) => item.id === entry.roundId);
      const question = round?.questions.find((item) => item.id === entry.questionId);
      return {
        ...entry,
        answer: displaySubmittedAnswer(question, entry.answer),
        roundTitle: round?.title ?? entry.roundId,
        questionPrompt: question?.prompt.text ?? entry.questionId,
      };
    }),
    questionRun: run,
    ledger: session.ledger,
    controls: {
      canStart: session.phase === "lobby",
      canAdvance:
        session.phase === "running" &&
        Boolean(run && ["revealed", "cancelled"].includes(run.phase)),
      canSkip: session.phase === "running" && Boolean(run),
      canPause: session.phase === "running",
      canResume: session.phase === "paused",
      canCancelQuestion: session.phase === "running" && Boolean(run),
      canResolveTiebreak:
        session.phase === "running" && Boolean(session.tieBreakStalemate),
    },
  };
}

export function projectReveal(session: Session, now: number, questionId?: string): RevealView | null {
  if (questionId) {
    const stored = (session.revealHistory ?? []).find((entry) => entry.view.questionId === questionId && entry.released);
    return stored?.view ?? null;
  }
  const run = session.questionRun;
  const { question, round } = current(session);
  if (!run || !question || run.phase !== "revealed") return null;
  const results = run.eligiblePlayerIds.map((playerId) => {
    const attempt = run.attempts[playerId];
    return {
      playerId,
      result: attempt?.result ?? ("noAnswer" as const),
      points:
        attempt?.points ??
        session.ledger
          .filter(
            (entry) =>
              entry.questionId === question.id &&
              entry.playerId === playerId &&
              !entry.voided,
          )
          .reduce((sum, entry) => sum + entry.points, 0),
      elapsedMs: attempt?.elapsedMs ?? null,
    };
  });
  return {
    questionId: question.id,
    roundId: round?.id,
    roundTitle: round?.title,
    questionPrompt: question.prompt.text,
    answer: displayAnswer(question),
    results,
    revealedAt: now,
  };
}

export function project(
  session: Session,
  role: ViewerRole,
  playerId?: PlayerId,
  random?: RandomSource,
): Projection {
  if (role === "host") return { role, view: projectHost(session) };
  if (role === "player") {
    if (!playerId)
      throw new Error("playerId is required for a player projection");
    return {
      role,
      public: projectPublic(session),
      private: projectPrivate(session, playerId, random),
    };
  }
  return { role, view: projectPublic(session) };
}
