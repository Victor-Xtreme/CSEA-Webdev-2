import type { PlayerId, QuestionId, RoundId, SessionId } from "../ids.js";
import type { ResolvedQuiz } from "../quiz/resolve.js";

export type SessionPhase =
  "lobby" | "question" | "roundReveal" | "leaderboard" | "finished";
export type QuestionPhase =
  | "answering"
  | "buzzing"
  | "buzzAnswering"
  | "turn"
  | "judging"
  | "revealed"
  | "cancelled";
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
  openedAt: number;
  deadlineAt: number | null;
  attempts: Record<PlayerId, Attempt>;
  eligiblePlayerIds: PlayerId[];
  buzzQueue: PlayerId[];
  currentPlayerId: PlayerId | null;
  passCount: number;
  hintVotes: Record<number, PlayerId[]>;
  revealedHintIndexes: number[];
}

export interface LedgerEntry {
  id: string;
  playerId: PlayerId;
  questionId: QuestionId;
  kind: "award" | "void" | "adjustment";
  points: number;
  voidsEntryId?: string;
  reason?: string;
  createdAt: number;
  createdBy: "engine" | "host";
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
}
