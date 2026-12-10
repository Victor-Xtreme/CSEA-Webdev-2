import type { PlayerId, QuestionId, RoundId, SessionId } from "../ids.js";
import type { ResolvedQuiz } from "../quiz/resolve.js";

export type SessionPhase = "lobby" | "running" | "paused" | "ended";
export type QuestionPhase =
  "preparing" | "open" | "closed" | "revealed" | "cancelled";
export type SegmentPhase =
  | "answering"
  | "buzzing"
  | "buzzClaiming"
  | "buzzAnswering"
  | "turn"
  | "judging";
export type AttemptResult = "correct" | "incorrect" | "pending";

export interface PlayerState {
  id: PlayerId;
  displayName: string;
  connected: boolean;
  joinedAt: number;
  lastSeenAt: number;
}

export interface Attempt {
  playerId: PlayerId;
  submittedAt: number;
  answer: string | string[] | boolean | number;
  result: AttemptResult;
  elapsedMs: number;
  points?: number;
}

export interface QuestionRun {
  roundId: RoundId;
  questionId: QuestionId;
  phase: QuestionPhase;
  segmentPhase: SegmentPhase | null;
  /**
   * When answers are accepted from. For a question with an image this is later than the moment the
   * question was shown, so the image can load first; every deadline is measured from here.
   */
  openedAt: number;
  deadlineAt: number | null;
  attempts: Record<PlayerId, Attempt>;
  eligiblePlayerIds: PlayerId[];
  buzzQueue: PlayerId[];
  currentPlayerId: PlayerId | null;
  passCount: number;
  hintVotes: Record<string, PlayerId[]>;
  revealedHintIndexes: number[];
  hardDeadlineAt?: number | null;
  servedPlayerIds?: PlayerId[];
  lockedOutPlayerIds?: PlayerId[];
  remainingMs?: number | null;
  hardRemainingMs?: number | null;
  buzzClaimDeadlineAt?: number | null;
  buzzClaimRemainingMs?: number | null;
  correctRank?: number;
  winnerPlayerId?: PlayerId | null;
  isTiebreak?: boolean;
}

export interface LedgerEntry {
  id: string;
  playerId: PlayerId;
  questionId: QuestionId | null;
  attemptId?: string;
  kind: "award" | "void" | "adjustment";
  points: number;
  voidsEntryId?: string;
  reason?: string;
  createdAt: number;
  createdBy: "engine" | "host";
  voided: boolean;
}

export interface Session {
  id: SessionId;
  roomCode: string;
  phase: SessionPhase;
  quiz: ResolvedQuiz;
  players: Record<PlayerId, PlayerState>;
  currentRoundIndex: number;
  currentQuestionIndex: number;
  questionRun: QuestionRun | null;
  ledger: LedgerEntry[];
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  revision: number;
  tieBreakEligiblePlayerIds?: PlayerId[] | null;
  pauseStartedAt?: number | null;
  kickedPlayerIds?: PlayerId[];
  tieBreakStalemate?: boolean;
  winnerPlayerId?: PlayerId | null;
}
