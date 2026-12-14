import type {
  Attempt,
  ErrorCode,
  LedgerEntry,
  PlayerId,
  QuestionRun,
  ResolvedRound,
  Session,
} from "@quizroom/schema";
import { grade } from "./grading/index.js";
import type { Answer } from "./grading/types.js";
import { scoreAttempt, scoreNoAnswer } from "./scoring/points.js";
import { appendEntries, voidQuestion } from "./scoring/ledger.js";
import {
  hintThreshold,
  eligibleHintVoters,
  revealHint,
  voteForHint,
} from "./hints.js";
import {
  timerId,
  type Command,
  type Effect,
  type RandomSource,
} from "./command.js";
import { IMAGE_PREPARE_MS, isQuestionAcceptingInput } from "./phases.js";
import { activePlayerIds, activePlayers } from "./players.js";
import { tiedLeaders } from "./tiebreak.js";
import { everyoneFinished } from "./segments/everyone.js";
import { canBuzz, buzzDeadline } from "./segments/buzzer.js";
import { remainingTurnPlayers } from "./segments/roundRobin.js";
import { projectReveal } from "./project.js";

export interface ReduceResult {
  session: Session;
  effects: Effect[];
}

const clone = <T>(value: T): T => structuredClone(value);
const currentRound = (session: Session): ResolvedRound | undefined =>
  session.quiz.rounds[session.currentRoundIndex];
type RuntimeQuestion = ResolvedRound["questions"][number];
const currentQuestion = (session: Session): RuntimeQuestion | undefined =>
  currentRound(session)?.questions[session.currentQuestionIndex];
const runId = (session: Session) =>
  session.questionRun &&
  timerId(session.id, session.questionRun.questionId, "question");
const timeId = (session: Session, purpose: string) =>
  session.questionRun &&
  timerId(session.id, session.questionRun.questionId, purpose);

function protocolError(
  effects: Effect[],
  playerId: PlayerId,
  code: ErrorCode,
  message: string,
) {
  effects.push({ type: "protocolError", playerId, code, message });
}

/** A player command naming a question other than the one in play is refused, so a late message never lands on the next one. */
function isStalePlayerCommand(
  effects: Effect[],
  playerId: PlayerId,
  run: QuestionRun | null,
  questionId: string,
): boolean {
  if (!run || run.questionId === questionId) return false;
  protocolError(
    effects,
    playerId,
    "STALE_QUESTION",
    "That question is no longer in play",
  );
  return true;
}

/** A host command that names a question which has moved on is dropped (logged, no state change). */
function isStaleHostCommand(
  effects: Effect[],
  run: QuestionRun | null,
  questionId: string | undefined,
): boolean {
  if (questionId === undefined || run?.questionId === questionId) return false;
  effects.push({
    type: "log",
    level: "warn",
    message: "host command for a question that is no longer in play",
    context: { questionId, current: run?.questionId ?? null },
  });
  return true;
}

function emitState(effects: Effect[], session: Session) {
  session.revision++;
  effects.push({ type: "broadcast", channel: "public", event: "view.public" });
  effects.push({ type: "broadcast", channel: "host", event: "view.host" });
  effects.push({ type: "broadcast", channel: "players", event: "view.private" });
  effects.push({ type: "persist" });
}

function stopTimer(effects: Effect[], id: string | null | undefined) {
  if (id) effects.push({ type: "cancelTimer", id });
}

function addLedger(
  session: Session,
  entry: Omit<LedgerEntry, "id" | "voided">,
) {
  const id = `${session.id}:ledger:${session.ledger.length + 1}`;
  session.ledger = appendEntries(session.ledger, {
    ...entry,
    id,
    voided: false,
  });
}

/** Maps the wire answer to the shape the graders take, or null when the type does not fit the question. */
function asAnswer(
  question: RuntimeQuestion,
  answer: string | string[] | boolean | number,
): Answer | null {
  switch (question.type) {
    case "mcq":
      return Array.isArray(answer)
        ? { optionIds: answer }
        : typeof answer === "string"
          ? { optionIds: [answer] }
          : null;
    case "text":
      return typeof answer === "string" ? { text: answer } : null;
    case "trueFalse":
      return typeof answer === "boolean" ? { value: answer } : null;
    case "numeric":
      return typeof answer === "number" || typeof answer === "string"
        ? { value: answer }
        : null;
  }
}

function eligibleAtOpen(
  session: Session,
  tied?: readonly PlayerId[],
): PlayerId[] {
  const tieSet = tied ? new Set(tied) : null;
  return activePlayers(session)
    .filter((player) => player.connected && (!tieSet || tieSet.has(player.id)))
    .map((player) => player.id);
}

function selectRandom<T>(
  items: readonly T[],
  random: RandomSource,
): T | undefined {
  if (!items.length) return undefined;
  const n = Math.max(0, Math.min(0.999999999999, random()));
  return items[Math.floor(n * items.length)];
}

function selectNextTurn(
  session: Session,
  round: Extract<ResolvedRound, { segment: "roundRobin" }>,
  random: RandomSource,
  requested?: PlayerId,
): PlayerId | undefined {
  const run = session.questionRun!;
  const remaining = remainingTurnPlayers(
    run.eligiblePlayerIds,
    run.servedPlayerIds ?? [],
    session.players,
  );
  if (requested) return remaining.includes(requested) ? requested : undefined;
  return round.turn.order === "sequential"
    ? remaining[0]
    : selectRandom(remaining, random);
}

function issueSchedule(
  session: Session,
  effects: Effect[],
  purpose: "question" | "turn" | "buzzClaim" | "buzzAnswer",
  at: number | null,
) {
  if (at === null) return;
  const id = timeId(session, purpose);
  if (id) effects.push({ type: "scheduleTimer", id, at, purpose });
}

function findNextPosition(
  session: Session,
  startRound: number,
  startQuestion: number,
): [number, number] | undefined {
  const rounds = session.quiz.rounds;
  for (let ri = startRound; ri < rounds.length; ri++) {
    const round = rounds[ri]!;
    if (round.tiebreak) continue;
    const qi0 = ri === startRound ? startQuestion : 0;
    if (qi0 < round.questions.length) return [ri, qi0];
  }
  return undefined;
}

function findNextTiebreakPosition(
  session: Session,
  startRound: number,
  startQuestion: number,
): [number, number] | undefined {
  for (let ri = startRound; ri < session.quiz.rounds.length; ri++) {
    const round = session.quiz.rounds[ri]!;
    if (!round.tiebreak) continue;
    const qi0 = ri === startRound ? startQuestion : 0;
    if (qi0 < round.questions.length) return [ri, qi0];
  }
  return undefined;
}

function openPosition(
  session: Session,
  effects: Effect[],
  now: number,
  roundIndex: number,
  questionIndex: number,
  random: RandomSource,
) {
  const round = session.quiz.rounds[roundIndex]!;
  const question = round.questions[questionIndex]!;
  session.currentRoundIndex = roundIndex;
  session.currentQuestionIndex = questionIndex;
  const eligible = eligibleAtOpen(
    session,
    round.tiebreak ? (session.tieBreakEligiblePlayerIds ?? []) : undefined,
  );
  const settings = question.settings;
  const timeLimit = settings.timeLimitSec * 1000;
  const isTiebreak = Boolean(round.tiebreak);
  // A question with an image opens a little later so the image can load before the clock starts.
  const opensAt = now + (question.prompt.image ? IMAGE_PREPARE_MS : 0);
  const run: QuestionRun = {
    roundId: round.id,
    questionId: question.id,
    phase: "preparing",
    segmentPhase: null,
    openedAt: opensAt,
    deadlineAt: opensAt + timeLimit,
    hardDeadlineAt: opensAt + timeLimit,
    hardRemainingMs: null,
    buzzClaimDeadlineAt: null,
    buzzClaimRemainingMs: null,
    attempts: {},
    eligiblePlayerIds: eligible,
    buzzQueue: [],
    currentPlayerId: null,
    passCount: 0,
    hintVotes: {},
    revealedHintIndexes: [],
    servedPlayerIds: [],
    lockedOutPlayerIds: [],
    correctRank: 0,
    isTiebreak,
    winnerPlayerId: null,
  };
  session.questionRun = run;
  run.phase = "open";
  run.segmentPhase =
    round.segment === "everyone"
      ? "answering"
      : round.segment === "buzzer"
        ? "buzzing"
        : "turn";
  if (round.segment === "roundRobin") {
    const first = selectNextTurn(session, round, random);
    if (!first) return resolveAllPassed(session, effects, now, question);
    run.currentPlayerId = first;
    run.servedPlayerIds!.push(first);
    issueSchedule(session, effects, "turn", run.deadlineAt);
  } else {
    issueSchedule(
      session,
      effects,
      "question",
      run.hardDeadlineAt ?? run.deadlineAt,
    );
  }
}

function award(
  session: Session,
  playerId: PlayerId,
  points: number,
  now: number,
  questionId: string | null,
  attemptId?: string,
) {
  addLedger(session, {
    playerId,
    questionId,
    attemptId,
    kind: "award",
    points,
    createdAt: now,
    createdBy: "engine",
  });
}

function revealQuestion(session: Session, effects: Effect[], now: number) {
  const run = session.questionRun;
  if (!run) return;
  stopTimer(effects, runId(session));
  stopTimer(effects, timeId(session, "turn"));
  stopTimer(effects, timeId(session, "buzzClaim"));
  stopTimer(effects, timeId(session, "buzzAnswer"));
  run.phase = "revealed";
  run.segmentPhase = null;
  run.deadlineAt = null;
  const round = currentRound(session);
  const reveal = projectReveal(session, now);
  if (round && reveal) {
    session.revealHistory ??= [];
    const policy = round.revealAnswers ?? "immediate";
    session.revealHistory.push({ roundId: round.id, policy, released: false, view: reveal });
    if (policy === "immediate") releaseAnswers(session, effects, (entry) => entry.view.questionId === run.questionId);
    else if (policy === "endOfRound" && session.currentQuestionIndex === round.questions.length - 1)
      releaseAnswers(session, effects, (entry) => entry.roundId === round.id);
  }
  if (session.phase === "ended") releaseQuizEndAnswers(session, effects);
  effects.push({
    type: "log",
    level: "info",
    message: "question.revealed",
    context: { questionId: run.questionId, at: now },
  });
}

function releaseAnswers(
  session: Session,
  effects: Effect[],
  include: (entry: NonNullable<Session["revealHistory"]>[number]) => boolean,
) {
  for (const entry of session.revealHistory ?? []) {
    if (entry.released || entry.policy === "never" || !include(entry)) continue;
    entry.released = true;
    effects.push({ type: "broadcast", channel: "all", event: "view.reveal", questionId: entry.view.questionId });
  }
}

function releaseQuizEndAnswers(session: Session, effects: Effect[]) {
  releaseAnswers(session, effects, (entry) => entry.policy === "endOfQuiz");
}

function closeEveryone(
  session: Session,
  effects: Effect[],
  now: number,
  awardNoAnswers = true,
) {
  const run = session.questionRun;
  const question = currentQuestion(session);
  if (!run || !question) return;
  stopTimer(effects, runId(session));
  // In a buzzer round only one player can answer at a time, so players who never buzzed are not penalised.
  if (awardNoAnswers) {
    for (const playerId of run.eligiblePlayerIds) {
      if (run.attempts[playerId]) continue;
      award(
        session,
        playerId,
        scoreNoAnswer(question.settings.scoring),
        now,
        question.id,
      );
    }
  }
  const pending = Object.values(run.attempts).some(
    (attempt) => attempt.result === "pending",
  );
  run.phase = "closed";
  run.segmentPhase = pending ? "judging" : null;
  if (!pending) revealQuestion(session, effects, now);
}

function resolveAllPassed(
  session: Session,
  effects: Effect[],
  now: number,
  question = currentQuestion(session),
) {
  const round = currentRound(session);
  if (
    !question ||
    !round ||
    round.segment !== "roundRobin" ||
    !session.questionRun
  )
    return;
  if (round.turn.onAllPassed === "cancel") {
    cancelQuestion(session, effects, now, "all players passed");
    return;
  }
  session.questionRun.phase = "closed";
  revealQuestion(session, effects, now);
}

function cancelQuestion(
  session: Session,
  effects: Effect[],
  now: number,
  reason?: string,
) {
  const run = session.questionRun;
  if (!run) return;
  stopTimer(effects, runId(session));
  stopTimer(effects, timeId(session, "turn"));
  stopTimer(effects, timeId(session, "buzzClaim"));
  stopTimer(effects, timeId(session, "buzzAnswer"));
  session.ledger = voidQuestion(session.ledger, run.questionId);
  run.phase = "cancelled";
  run.segmentPhase = null;
  run.deadlineAt = null;
  effects.push({
    type: "log",
    level: "info",
    message: "question.cancelled",
    context: { questionId: run.questionId, reason, at: now },
  });
}

function addAttempt(
  session: Session,
  playerId: PlayerId,
  raw: string | string[] | boolean | number,
  now: number,
  result: Attempt["result"],
  points?: number,
): Attempt | undefined {
  const run = session.questionRun;
  const question = currentQuestion(session);
  if (!run || !question) return;
  // Round-robin measures from the start of the current turn (deadlineAt = turn start + limit);
  // other segments measure from when the question opened (openedAt is shifted on resume).
  const limitMs = question.settings.timeLimitSec * 1000;
  const elapsedMs =
    currentRound(session)?.segment === "roundRobin" && run.deadlineAt !== null
      ? Math.max(0, limitMs - Math.max(0, run.deadlineAt - now))
      : Math.max(0, now - run.openedAt);
  const attempt: Attempt = {
    playerId,
    submittedAt: now,
    answer: raw,
    result,
    elapsedMs,
    passDepth: run.passCount,
    ...(points !== undefined ? { points } : {}),
  };
  run.attempts[playerId] = attempt;
  session.answerHistory ??= [];
  session.answerHistory.push({ ...attempt, roundId: run.roundId, questionId: run.questionId });
  return attempt;
}

function updateAnswerHistory(session: Session, attempt: Attempt, questionId: string) {
  const entry = [...(session.answerHistory ?? [])].reverse().find((item) =>
    item.questionId === questionId && item.playerId === attempt.playerId && item.submittedAt === attempt.submittedAt,
  );
  if (!entry) return;
  entry.result = attempt.result;
  if (attempt.points === undefined) delete entry.points;
  else entry.points = attempt.points;
  for (const reveal of session.revealHistory ?? []) {
    if (reveal.view.questionId !== questionId) continue;
    const result = reveal.view.results.find((item) => item.playerId === attempt.playerId);
    if (result) {
      result.result = attempt.result;
      result.points = attempt.points ?? 0;
    }
  }
}

function scoreGradedAttempt(
  session: Session,
  playerId: PlayerId,
  result: "correct" | "incorrect",
  now: number,
  attempt: Attempt,
  depth = 0,
) {
  const question = currentQuestion(session)!;
  const run = session.questionRun!;
  if (result === "correct") run.correctRank = (run.correctRank ?? 0) + 1;
  const points = scoreAttempt({
    scoring: question.settings!.scoring!,
    verdict: result,
    depth,
    elapsedMs: attempt.elapsedMs,
    durationMs: question.settings!.timeLimitSec! * 1000,
    rank: run.correctRank ?? 1,
  });
  attempt.points = points;
  updateAnswerHistory(session, attempt, question.id);
  award(
    session,
    playerId,
    points,
    now,
    question.id,
    `${question.id}:${playerId}:${attempt.submittedAt}`,
  );
  return points;
}

function isQuestionVoided(session: Session, questionId: string) {
  return session.ledger.some((entry) => entry.kind === "void" && entry.questionId === questionId && !entry.voided);
}

function voidQuestionForEveryone(session: Session, questionId: string, now: number) {
  session.ledger = voidQuestion(session.ledger, questionId);
  for (const reveal of session.revealHistory ?? []) {
    if (reveal.view.questionId !== questionId) continue;
    for (const result of reveal.view.results) result.points = 0;
  }
  addLedger(session, {
    playerId: "system",
    questionId,
    kind: "void",
    points: 0,
    reason: "Question voided by host",
    createdAt: now,
    createdBy: "host",
  });
}

function finishBuzzAttempt(
  session: Session,
  effects: Effect[],
  now: number,
  correct: boolean,
) {
  const run = session.questionRun!;
  const round = currentRound(session) as Extract<
    ResolvedRound,
    { segment: "buzzer" }
  >;
  const question = currentQuestion(session)!;
  const playerId = run.currentPlayerId!;
  const attempt = run.attempts[playerId]!;
  stopTimer(effects, timeId(session, "buzzAnswer"));
  if (correct) {
    scoreGradedAttempt(session, playerId, "correct", now, attempt);
    if (run.isTiebreak) {
      run.winnerPlayerId = playerId;
      session.winnerPlayerId = playerId;
      session.phase = "ended";
      session.finishedAt = now;
      run.phase = "closed";
      run.segmentPhase = null;
      revealQuestion(session, effects, now);
      return;
    }
    run.phase = "closed";
    run.segmentPhase = null;
    revealQuestion(session, effects, now);
    return;
  }
  scoreGradedAttempt(session, playerId, "incorrect", now, attempt);
  run.buzzQueue = run.buzzQueue.filter((id) => id !== playerId);
  if (round.buzz.lockoutAfterWrong) run.lockedOutPlayerIds!.push(playerId);
  else delete run.attempts[playerId];
  if (question.hints?.length) maybeThresholdHint(session, question);
  run.currentPlayerId = null;
  run.phase = "open";
  run.segmentPhase = "buzzing";
  run.deadlineAt = run.hardDeadlineAt ?? now;
  if (run.deadlineAt <= now) closeBuzzer(session, effects, now);
}

function closeBuzzer(session: Session, effects: Effect[], now: number) {
  const run = session.questionRun;
  if (!run) return;
  stopTimer(effects, runId(session));
  stopTimer(effects, timeId(session, "buzzAnswer"));
  if (run.isTiebreak) {
    run.phase = "closed";
    run.segmentPhase = null;
    revealQuestion(session, effects, now);
  } else {
    closeEveryone(session, effects, now, false);
  }
}

function setNextTurn(
  session: Session,
  effects: Effect[],
  now: number,
  random: RandomSource,
  target?: PlayerId,
  forceRandom = false,
) {
  const round = currentRound(session);
  const run = session.questionRun;
  if (!run || !round || round.segment !== "roundRobin") return;
  stopTimer(effects, timeId(session, "turn"));
  const next = target
    ? selectNextTurn(session, round, random, target)
    : forceRandom
      ? selectRandom(
          remainingTurnPlayers(
            run.eligiblePlayerIds,
            run.servedPlayerIds ?? [],
            session.players,
          ),
          random,
        )
      : selectNextTurn(session, round, random);
  if (!next || (round.turn.maxPasses !== -1 && run.passCount >= round.turn.maxPasses)) {
    resolveAllPassed(session, effects, now);
    return;
  }
  run.currentPlayerId = next;
  run.phase = "open";
  run.segmentPhase = "turn";
  if (!run.servedPlayerIds!.includes(next)) run.servedPlayerIds!.push(next);
  run.deadlineAt =
    now + currentQuestion(session)!.settings!.timeLimitSec! * 1000;
  issueSchedule(session, effects, "turn", run.deadlineAt);
  const activeQuestion = currentQuestion(session);
  if (activeQuestion?.hints?.length)
    maybeThresholdHint(session, activeQuestion);
}

function nextQuestion(
  session: Session,
  effects: Effect[],
  now: number,
  random: RandomSource,
) {
  if (session.tieBreakStalemate) return false;
  const run = session.questionRun;
  if (run && !["revealed", "cancelled"].includes(run.phase)) return false;
  const finishedRound = run && currentRound(session);
  if (finishedRound && session.currentQuestionIndex === finishedRound.questions.length - 1)
    releaseAnswers(session, effects, (entry) => entry.roundId === finishedRound.id && entry.policy === "endOfRound");
  const startRound = run ? session.currentRoundIndex : 0;
  const startQuestion = run ? session.currentQuestionIndex + 1 : 0;
  let next = session.tieBreakEligiblePlayerIds
    ? findNextTiebreakPosition(session, startRound, startQuestion)
    : findNextPosition(session, startRound, startQuestion);
  if (!next && !session.tieBreakEligiblePlayerIds) {
    const tied = tiedLeaders(session.ledger, activePlayerIds(session));
    const tieRounds = session.quiz.rounds.some((round) => round.tiebreak);
    if (tied.length > 1 && tieRounds) {
      session.tieBreakEligiblePlayerIds = tied;
      next = findNextTiebreakPosition(session, 0, 0);
    }
  }
  if (!next) {
    if (session.tieBreakEligiblePlayerIds) {
      session.questionRun = null;
      session.tieBreakStalemate = true;
      return true;
    }
    session.phase = "ended";
    session.finishedAt = now;
    session.questionRun = null;
    releaseQuizEndAnswers(session, effects);
    return true;
  }
  openPosition(session, effects, now, next[0], next[1], random);
  return true;
}

export function reduce(
  sessionInput: Session,
  command: Command,
  now: number,
  random: RandomSource,
): ReduceResult {
  const session = clone(sessionInput);
  const effects: Effect[] = [];
  let changed = false;
  const run = () => session.questionRun;
  const round = () => currentRound(session);
  const question = () => currentQuestion(session);

  switch (command.type) {
    case "player.join": {
      if (session.phase !== "lobby") break;
      if ((session.kickedPlayerIds ?? []).includes(command.playerId)) break;
      const existing = session.players[command.playerId];
      session.players[command.playerId] = existing
        ? {
            ...existing,
            connected: true,
            displayName: command.displayName.trim(),
            lastSeenAt: now,
          }
        : {
            id: command.playerId,
            displayName: command.displayName.trim(),
            connected: true,
            joinedAt: now,
            lastSeenAt: now,
          };
      changed = true;
      break;
    }
    case "player.disconnect":
    case "player.reconnect": {
      const player = session.players[command.playerId];
      if (!player || (session.kickedPlayerIds ?? []).includes(command.playerId))
        break;
      player.connected = command.type === "player.reconnect";
      player.lastSeenAt = now;
      if (
        command.type === "player.disconnect" &&
        run()?.phase === "open" &&
        run()?.segmentPhase === "turn" &&
        run()?.currentPlayerId === command.playerId
      ) {
        run()!.passCount++;
        setNextTurn(session, effects, now, random);
      }
      const activeQuestion = question();
      if (command.type === "player.disconnect" && activeQuestion?.hints?.length)
        maybeThresholdHint(session, activeQuestion);
      changed = true;
      break;
    }
    case "player.kick": {
      if (!session.players[command.playerId]) break;
      session.kickedPlayerIds ??= [];
      if (!session.kickedPlayerIds.includes(command.playerId))
        session.kickedPlayerIds.push(command.playerId);
      session.players[command.playerId]!.connected = false;
      if (
        run()?.currentPlayerId === command.playerId &&
        round()?.segment === "roundRobin"
      ) {
        run()!.passCount++;
        setNextTurn(session, effects, now, random);
      }
      const activeQuestion = question();
      if (activeQuestion?.hints?.length)
        maybeThresholdHint(session, activeQuestion);
      changed = true;
      break;
    }
    case "game.start": {
      if (
        session.phase !== "lobby" ||
        !Object.values(session.players).some((p) => p.connected)
      )
        break;
      session.phase = "running";
      session.startedAt = now;
      nextQuestion(session, effects, now, random);
      changed = true;
      break;
    }
    case "game.pause": {
      if (session.phase !== "running") break;
      const active = run();
      if (active?.deadlineAt !== null && active?.deadlineAt !== undefined) {
        active.remainingMs = Math.max(0, active.deadlineAt - now);
        if (round()?.segment === "buzzer") {
          active.hardRemainingMs = Math.max(
            0,
            (active.hardDeadlineAt ?? active.deadlineAt) - now,
          );
          stopTimer(effects, runId(session));
          if (active.segmentPhase === "buzzClaiming") {
            active.buzzClaimRemainingMs = Math.max(
              0,
              (active.buzzClaimDeadlineAt ?? now) - now,
            );
            stopTimer(effects, timeId(session, "buzzClaim"));
          }
          if (active.segmentPhase === "buzzAnswering")
            stopTimer(effects, timeId(session, "buzzAnswer"));
        } else {
          const purpose =
            round()?.segment === "roundRobin" ? "turn" : "question";
          stopTimer(effects, timeId(session, purpose));
        }
      }
      session.phase = "paused";
      session.pauseStartedAt = now;
      session.pauseReason = command.reason ?? "host";
      changed = true;
      break;
    }
    case "game.resume": {
      if (session.phase !== "paused") break;
      session.phase = "running";
      delete session.pauseReason;
      const active = run();
      if (active && session.pauseStartedAt != null)
        active.openedAt += Math.max(0, now - session.pauseStartedAt);
      if (active?.remainingMs !== null && active?.remainingMs !== undefined) {
        active.deadlineAt = now + active.remainingMs;
        if (round()?.segment === "buzzer") {
          active.hardDeadlineAt =
            now + (active.hardRemainingMs ?? active.remainingMs);
          issueSchedule(session, effects, "question", active.hardDeadlineAt);
          if (active.segmentPhase === "buzzClaiming") {
            active.buzzClaimDeadlineAt =
              now + (active.buzzClaimRemainingMs ?? 0);
            issueSchedule(
              session,
              effects,
              "buzzClaim",
              active.buzzClaimDeadlineAt,
            );
            active.buzzClaimRemainingMs = null;
          }
          if (active.segmentPhase === "buzzAnswering")
            issueSchedule(session, effects, "buzzAnswer", active.deadlineAt);
          active.hardRemainingMs = null;
        } else {
          const purpose =
            round()?.segment === "roundRobin" ? "turn" : "question";
          issueSchedule(session, effects, purpose, active.deadlineAt);
        }
        active.remainingMs = null;
      }
      session.pauseStartedAt = null;
      changed = true;
      break;
    }
    case "runtime.restore": {
      const active = run();
      const activeRound = round();
      if (session.phase !== "running" || !active || active.phase !== "open" || !activeRound) break;
      if (activeRound.segment === "buzzer") {
        issueSchedule(session, effects, "question", active.hardDeadlineAt ?? active.deadlineAt);
        if (active.segmentPhase === "buzzClaiming")
          issueSchedule(session, effects, "buzzClaim", active.buzzClaimDeadlineAt ?? active.deadlineAt);
        if (active.segmentPhase === "buzzAnswering")
          issueSchedule(session, effects, "buzzAnswer", active.deadlineAt);
      } else if (activeRound.segment === "roundRobin") {
        if (active.currentPlayerId && !active.awaitingHostPass)
          issueSchedule(session, effects, "turn", active.deadlineAt);
      } else {
        issueSchedule(session, effects, "question", active.deadlineAt);
      }
      break;
    }
    case "game.end":
      if (session.phase === "ended") break;
      stopTimer(effects, runId(session));
      stopTimer(effects, timeId(session, "turn"));
      stopTimer(effects, timeId(session, "buzzClaim"));
      stopTimer(effects, timeId(session, "buzzAnswer"));
      if (run() && !["revealed", "cancelled"].includes(run()!.phase)) {
        const hasPendingJudgement = Object.values(run()!.attempts).some((attempt) => attempt.result === "pending");
        if (hasPendingJudgement) {
          run()!.phase = "closed";
          run()!.segmentPhase = "judging";
        } else revealQuestion(session, effects, now);
      }
      session.phase = "ended";
      session.finishedAt = now;
      releaseQuizEndAnswers(session, effects);
      changed = true;
      break;
    case "question.next":
      if (session.phase !== "running") break;
      changed = nextQuestion(session, effects, now, random);
      break;
    case "question.skip": {
      const active = run();
      if (
        session.phase !== "running" ||
        !active ||
        active.questionId !== command.questionId ||
        isStaleHostCommand(effects, active, command.questionId)
      ) break;
      cancelQuestion(session, effects, now, "skipped by host");
      voidQuestionForEveryone(session, active.questionId, now);
      changed = nextQuestion(session, effects, now, random);
      break;
    }
    case "question.cancel":
      if (
        session.phase !== "running" ||
        !run() ||
        isStaleHostCommand(effects, run(), command.questionId)
      )
        break;
      cancelQuestion(session, effects, now, command.reason);
      changed = true;
      break;
    case "question.void": {
      const questionExists = session.quiz.rounds.some((item) => item.questions.some((candidate) => candidate.id === command.questionId));
      if (!questionExists || isQuestionVoided(session, command.questionId)) break;
      const active = run();
      if (
        session.phase === "running" &&
        active?.questionId === command.questionId &&
        !["revealed", "cancelled"].includes(active.phase)
      )
        cancelQuestion(session, effects, now, "voided by host");
      voidQuestionForEveryone(session, command.questionId, now);
      changed = true;
      break;
    }
    case "answer.submit": {
      if (isStalePlayerCommand(effects, command.playerId, run(), command.questionId))
        break;
      if (
        session.phase !== "running" ||
        !run() ||
        !question() ||
        !round() ||
        !isQuestionAcceptingInput(run()!)
      ) {
        protocolError(
          effects,
          command.playerId,
          "NOT_ACCEPTING_ANSWERS",
          "The question is not accepting answers",
        );
        break;
      }
      const active = run()!;
      const q = question()!;
      if (now < active.openedAt) {
        protocolError(
          effects,
          command.playerId,
          "NOT_ACCEPTING_ANSWERS",
          "The question has not opened yet",
        );
        break;
      }
      if (active.deadlineAt !== null && now >= active.deadlineAt) {
        if (round()!.segment === "everyone")
          closeEveryone(session, effects, now);
        else if (round()!.segment === "buzzer")
          closeBuzzer(session, effects, now);
        else {
          active.passCount++;
          setNextTurn(session, effects, now, random);
        }
        changed = true;
        break;
      }
      if (
        !active.eligiblePlayerIds.includes(command.playerId) ||
        active.attempts[command.playerId]
      ) {
        protocolError(
          effects,
          command.playerId,
          "ALREADY_SUBMITTED",
          "You are not eligible to answer again",
        );
        break;
      }
      const segment = round()!.segment;
      if (
        segment === "buzzer" &&
        (active.segmentPhase !== "buzzAnswering" ||
          active.currentPlayerId !== command.playerId)
      ) {
        protocolError(
          effects,
          command.playerId,
          "INVALID_PHASE",
          "Buzz before submitting an answer",
        );
        break;
      }
      if (
        segment === "roundRobin" &&
        (active.segmentPhase !== "turn" ||
          active.currentPlayerId !== command.playerId)
      ) {
        protocolError(
          effects,
          command.playerId,
          "INVALID_PHASE",
          "It is not your turn",
        );
        break;
      }
      const parsedAnswer = asAnswer(q, command.answer);
      const verdict = parsedAnswer ? grade(q, parsedAnswer) : "invalid";
      if (verdict === "invalid") {
        protocolError(
          effects,
          command.playerId,
          "INVALID_ANSWER",
          "Answer shape or value is invalid",
        );
        break;
      }
      const attempt = addAttempt(
        session,
        command.playerId,
        command.answer,
        now,
        verdict === "pending" ? "pending" : verdict,
      );
      if (!attempt) break;
      changed = true;
      if (segment === "everyone") {
        if (verdict !== "pending")
          scoreGradedAttempt(session, command.playerId, verdict, now, attempt);
        const hints = question()!.hints ?? [];
        if (hints.length) maybeThresholdHint(session, question()!);
        const everyone = currentRound(session) as Extract<
          ResolvedRound,
          { segment: "everyone" }
        >;
        if (
          everyoneFinished(
            active.eligiblePlayerIds,
            active.attempts,
            everyone.closeWhenAllAnswered,
          )
        )
          closeEveryone(session, effects, now);
      } else if (segment === "buzzer") {
        if (verdict === "pending") {
          active.phase = "closed";
          active.segmentPhase = "judging";
          stopTimer(effects, timeId(session, "buzzAnswer"));
        } else finishBuzzAttempt(session, effects, now, verdict === "correct");
      } else {
        const config = currentRound(session) as Extract<
          ResolvedRound,
          { segment: "roundRobin" }
        >;
        if (verdict !== "pending") {
          scoreGradedAttempt(
            session,
            command.playerId,
            verdict,
            now,
            attempt,
            active.passCount,
          );
          if (verdict === "incorrect" && config.turn.onWrong === "pass") {
            active.passCount++;
            setNextTurn(session, effects, now, random);
          } else {
            active.phase = "closed";
            active.segmentPhase = null;
            revealQuestion(session, effects, now);
          }
        } else {
          active.phase = "closed";
          active.segmentPhase = "judging";
        }
      }
      break;
    }
    case "buzz": {
      if (isStalePlayerCommand(effects, command.playerId, run(), command.questionId))
        break;
      const active = run();
      const config = round();
      if (
        session.phase !== "running" ||
        !active ||
        !config ||
        config.segment !== "buzzer" ||
        active.phase !== "open" ||
        now < active.openedAt ||
        !["buzzing", "buzzClaiming"].includes(active.segmentPhase ?? "")
      )
        break;
      if (
        active.hardDeadlineAt !== null &&
        active.hardDeadlineAt !== undefined &&
        now >= active.hardDeadlineAt
      ) {
        closeBuzzer(session, effects, now);
        changed = true;
        break;
      }
      if (
        !canBuzz(
          command.playerId,
          active.eligiblePlayerIds,
          active.lockedOutPlayerIds ?? [],
          Boolean(session.players[command.playerId]?.connected),
        )
      )
        break;
      if (!active.buzzQueue.includes(command.playerId))
        active.buzzQueue.push(command.playerId);
      if (active.segmentPhase === "buzzing") {
        active.segmentPhase = "buzzClaiming";
        active.buzzClaimDeadlineAt = Math.min(
          now + 75,
          active.hardDeadlineAt ?? now + 75,
        );
        issueSchedule(
          session,
          effects,
          "buzzClaim",
          active.buzzClaimDeadlineAt,
        );
      }
      changed = true;
      break;
    }
    case "turn.pass": {
      if (isStalePlayerCommand(effects, command.playerId, run(), command.questionId))
        break;
      const active = run();
      const config = round();
      if (
        session.phase !== "running" ||
        !active ||
        !config ||
        config.segment !== "roundRobin" ||
        active.phase !== "open" ||
        now < active.openedAt ||
        active.segmentPhase !== "turn" ||
        active.awaitingHostPass ||
        active.currentPlayerId !== command.playerId
      )
        break;
      if (config.turn.maxPasses !== -1 && active.passCount >= config.turn.maxPasses) {
        resolveAllPassed(session, effects, now);
        changed = true;
        break;
      }
      if (!config.turn.passTo.length || active.awaitingHostPass) break;
      stopTimer(effects, timeId(session, "turn"));
      active.passCount++;
      if (config.turn.maxPasses !== -1 && active.passCount >= config.turn.maxPasses) {
        resolveAllPassed(session, effects, now);
      } else if (!remainingTurnPlayers(active.eligiblePlayerIds, active.servedPlayerIds ?? [], session.players).length) {
        resolveAllPassed(session, effects, now);
      } else if (config.turn.passTo.includes("selected")) {
        active.awaitingHostPass = true;
        active.deadlineAt = null;
      } else setNextTurn(session, effects, now, random, undefined, true);
      changed = true;
      break;
    }
    case "turn.hostPass": {
      const active = run();
      const config = round();
      if (
        session.phase !== "running" ||
        !active ||
        !config ||
        config.segment !== "roundRobin" ||
        active.phase !== "open" ||
        active.segmentPhase !== "turn" ||
        !active.awaitingHostPass ||
        isStaleHostCommand(effects, active, command.questionId)
      ) break;
      if (command.targetPlayerId) {
        if (!config.turn.passTo.includes("selected")) break;
        if (!remainingTurnPlayers(active.eligiblePlayerIds, active.servedPlayerIds ?? [], session.players).includes(command.targetPlayerId)) break;
      } else if (!config.turn.passTo.includes("random")) break;
      active.awaitingHostPass = false;
      setNextTurn(session, effects, now, random, command.targetPlayerId, !command.targetPlayerId);
      changed = true;
      break;
    }
    case "turn.cancel": {
      if (isStalePlayerCommand(effects, command.playerId, run(), command.questionId))
        break;
      const active = run();
      const config = round();
      if (
        session.phase !== "running" ||
        !active ||
        !config ||
        config.segment !== "roundRobin" ||
        config.turn.allowCancel !== true ||
        active.phase !== "open" ||
        now < active.openedAt ||
        active.segmentPhase !== "turn" ||
        active.awaitingHostPass ||
        active.currentPlayerId !== command.playerId
      )
        break;
      cancelQuestion(session, effects, now, "cancelled by turn holder");
      changed = true;
      break;
    }
    case "hint.vote": {
      if (isStalePlayerCommand(effects, command.playerId, run(), command.questionId))
        break;
      const active = run();
      const q = question();
      if (!active || !q || now < active.openedAt) break;
      if (!voteForHint(session, q, command.playerId, command.hintIndex)) break;
      changed = true;
      break;
    }
    case "hint.forceReveal": {
      const active = run();
      const q = question();
      if (!active || !q?.hints || isStaleHostCommand(effects, active, command.questionId))
        break;
      const index = command.hintIndex ?? active.revealedHintIndexes.length;
      if (index >= q.hints.length) break;
      if (revealHint(active, index)) {
        changed = true;
      }
      break;
    }
    case "judge.decide": {
      const active = run();
      const activeAttempt = active && command.questionId === active.questionId ? active.attempts[command.playerId] : undefined;
      const isHistoricalAnswer = Boolean(command.questionId && (!activeAttempt || (command.submittedAt !== undefined && command.submittedAt !== activeAttempt.submittedAt)));
      if (command.questionId && isHistoricalAnswer) {
        const history = session.answerHistory ?? [];
        const historyIndex = history.findIndex((entry) => entry.playerId === command.playerId && entry.questionId === command.questionId && (command.submittedAt === undefined || entry.submittedAt === command.submittedAt));
        const entry = history[historyIndex];
        const historicalRound = session.quiz.rounds.find((item) => item.id === entry?.roundId);
        const historicalQuestion = historicalRound?.questions.find((item) => item.id === command.questionId);
        if (!entry || !historicalQuestion || isQuestionVoided(session, command.questionId)) break;
        const attemptId = `${entry.questionId}:${entry.playerId}:${entry.submittedAt}`;
        session.ledger = session.ledger.map((ledgerEntry) =>
          ledgerEntry.attemptId === attemptId && !ledgerEntry.voided
            ? { ...ledgerEntry, voided: true }
            : ledgerEntry,
        );
        entry.result = command.correct ? "correct" : "incorrect";
        const rank = history.slice(0, historyIndex).filter((previous) => previous.questionId === entry.questionId && previous.result === "correct").length + 1;
        entry.points = scoreAttempt({
          scoring: historicalQuestion.settings.scoring,
          verdict: entry.result,
          depth: entry.passDepth ?? 0,
          elapsedMs: entry.elapsedMs,
          durationMs: historicalQuestion.settings.timeLimitSec * 1000,
          rank,
        });
        addLedger(session, {
          playerId: entry.playerId,
          questionId: entry.questionId,
          attemptId,
          kind: "award",
          points: entry.points,
          createdAt: now,
          createdBy: "engine",
        });
        for (const reveal of session.revealHistory ?? []) {
          if (reveal.view.questionId !== entry.questionId) continue;
          const result = reveal.view.results.find((item) => item.playerId === entry.playerId);
          if (result) {
            result.result = entry.result;
            result.points = entry.points;
          }
        }
        changed = true;
        break;
      }
      const q = question();
      const attempt = active?.attempts[command.playerId];
      if (
        !active ||
        !q ||
        !attempt ||
        isQuestionVoided(session, active.questionId) ||
        (active.phase !== "closed" && attempt.result === "pending") ||
        isStaleHostCommand(effects, active, command.questionId)
      )
        break;
      const wasRevealed = active.phase === "revealed";
      const oldAttemptId = `${q.id}:${command.playerId}:${attempt.submittedAt}`;
      session.ledger = session.ledger.map((entry) =>
        entry.attemptId === oldAttemptId && !entry.voided
          ? { ...entry, voided: true }
          : entry,
      );
      attempt.result = command.correct ? "correct" : "incorrect";
      if (round()?.segment === "buzzer") {
        finishBuzzAttempt(session, effects, now, command.correct);
        changed = true;
        break;
      }
      scoreGradedAttempt(
        session,
        command.playerId,
        attempt.result,
        now,
        attempt,
        active.passCount,
      );
      changed = true;
      if (
        !wasRevealed &&
        Object.values(active.attempts).every(
          (item) => item.result !== "pending",
        )
      ) {
        const current = round();
        if (session.phase === "ended")
          revealQuestion(session, effects, now);
        else if (current?.segment === "everyone")
          revealQuestion(session, effects, now);
        else if (
          current?.segment === "roundRobin" &&
          !command.correct &&
          current.turn.onWrong === "pass"
        ) {
          active.passCount++;
          setNextTurn(session, effects, now, random);
        } else revealQuestion(session, effects, now);
      }
      break;
    }
    case "host.scoreAdjust":
      if (
        !session.players[command.playerId] ||
        !Number.isFinite(command.points)
      )
        break;
      addLedger(session, {
        playerId: command.playerId,
        questionId: null,
        kind: "adjustment",
        points: command.points,
        reason: command.reason,
        createdAt: now,
        createdBy: "host",
      });
      changed = true;
      break;
    case "tiebreak.resolve":
      if (!session.tieBreakStalemate || session.phase !== "running") break;
      if (
        command.winnerPlayerId &&
        !session.tieBreakEligiblePlayerIds?.includes(command.winnerPlayerId)
      )
        break;
      session.winnerPlayerId = command.winnerPlayerId ?? null;
      session.tieBreakStalemate = false;
      session.phase = "ended";
      session.finishedAt = now;
      releaseQuizEndAnswers(session, effects);
      changed = true;
      break;
    case "timer.fired": {
      const active = run();
      if (!active || session.phase !== "running") break;
      if (
        command.purpose === "question" &&
        command.timerId === runId(session)
      ) {
        if (now < (active.hardDeadlineAt ?? active.deadlineAt ?? Infinity))
          break;
        if (round()?.segment === "buzzer") closeBuzzer(session, effects, now);
        else closeEveryone(session, effects, now);
        changed = true;
      } else if (
        command.purpose === "buzzClaim" &&
        command.timerId === timeId(session, "buzzClaim") &&
        active.phase === "open" &&
        active.segmentPhase === "buzzClaiming" &&
        now >= (active.buzzClaimDeadlineAt ?? Infinity)
      ) {
        if (
          active.hardDeadlineAt !== null &&
          active.hardDeadlineAt !== undefined &&
          now >= active.hardDeadlineAt
        ) {
          closeBuzzer(session, effects, now);
          changed = true;
          break;
        }
        const candidates = active.buzzQueue.filter((id) =>
          canBuzz(
            id,
            active.eligiblePlayerIds,
            active.lockedOutPlayerIds ?? [],
            Boolean(session.players[id]?.connected),
          ),
        );
        active.currentPlayerId = selectRandom(candidates, random) ?? null;
        if (!active.currentPlayerId) {
          active.segmentPhase = "buzzing";
          active.buzzQueue = [];
        } else {
          const buzzerRound = round();
          if (buzzerRound?.segment !== "buzzer") break;
          active.segmentPhase = "buzzAnswering";
          active.deadlineAt = buzzDeadline(
            now,
            buzzerRound.buzz.answerWindowSec * 1000,
            active.hardDeadlineAt ?? null,
          );
          issueSchedule(session, effects, "buzzAnswer", active.deadlineAt);
        }
        changed = true;
      } else if (
        command.purpose === "turn" &&
        command.timerId === timeId(session, "turn") &&
        round()?.segment === "roundRobin"
      ) {
        if (now < (active.deadlineAt ?? Infinity)) break;
        active.passCount++;
        setNextTurn(session, effects, now, random);
        changed = true;
      } else if (
        command.purpose === "buzzAnswer" &&
        command.timerId === timeId(session, "buzzAnswer") &&
        active.phase === "open" &&
        active.segmentPhase === "buzzAnswering"
      ) {
        if (now < (active.deadlineAt ?? Infinity)) break;
        const playerId = active.currentPlayerId!;
        const attempt = addAttempt(session, playerId, "", now, "incorrect");
        if (attempt) finishBuzzAttempt(session, effects, now, false);
        changed = true;
      }
      break;
    }
  }

  if (changed) emitState(effects, session);
  return { session: changed ? session : sessionInput, effects };
}

function maybeThresholdHint(session: Session, question: RuntimeQuestion) {
  const run = session.questionRun;
  if (!run || !question.hints) return;
  const eligible = eligibleHintVoters(session).length;
  const votes = run.hintVotes[run.revealedHintIndexes.length] ?? [];
  if (
    eligible > 0 &&
    votes.length >=
      hintThreshold(
        eligible,
        question.settings!.hintVoting!.ratio!,
        question.settings!.hintVoting!.minVotes!,
      )
  ) {
    revealHint(run, run.revealedHintIndexes.length);
  }
}
