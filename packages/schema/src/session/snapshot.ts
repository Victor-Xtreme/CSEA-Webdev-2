import { z } from "zod";
import { QuizSchema } from "../quiz/quiz.js";
import { resolveQuiz } from "../quiz/resolve.js";
import { RevealViewSchema } from "../views/reveal.js";

const AnswerSchema = z.union([z.string(), z.array(z.string()), z.boolean(), z.number()]);
const AttemptSchema = z.object({
  playerId: z.string(),
  submittedAt: z.number(),
  answer: AnswerSchema,
  result: z.enum(["correct", "incorrect", "pending"]),
  elapsedMs: z.number(),
  passDepth: z.number().optional(),
  points: z.number().optional(),
}).strict();

const QuestionRunSchema = z.object({
  roundId: z.string(),
  questionId: z.string(),
  phase: z.enum(["preparing", "open", "closed", "revealed", "cancelled"]),
  segmentPhase: z.enum(["answering", "buzzing", "buzzClaiming", "buzzAnswering", "turn", "judging"]).nullable(),
  openedAt: z.number(),
  deadlineAt: z.number().nullable(),
  attempts: z.record(z.string(), AttemptSchema),
  eligiblePlayerIds: z.array(z.string()),
  buzzQueue: z.array(z.string()),
  currentPlayerId: z.string().nullable(),
  passCount: z.number().int(),
  hintVotes: z.record(z.string(), z.array(z.string())),
  revealedHintIndexes: z.array(z.number().int()),
  hardDeadlineAt: z.number().nullable().optional(),
  servedPlayerIds: z.array(z.string()).optional(),
  awaitingHostPass: z.boolean().optional(),
  lockedOutPlayerIds: z.array(z.string()).optional(),
  remainingMs: z.number().nullable().optional(),
  hardRemainingMs: z.number().nullable().optional(),
  buzzClaimDeadlineAt: z.number().nullable().optional(),
  buzzClaimRemainingMs: z.number().nullable().optional(),
  correctRank: z.number().int().optional(),
  winnerPlayerId: z.string().nullable().optional(),
  isTiebreak: z.boolean().optional(),
}).strict();

const LedgerEntrySchema = z.object({
  id: z.string(),
  playerId: z.string(),
  questionId: z.string().nullable(),
  attemptId: z.string().optional(),
  kind: z.enum(["award", "void", "adjustment"]),
  points: z.number(),
  voidsEntryId: z.string().optional(),
  reason: z.string().optional(),
  createdAt: z.number(),
  createdBy: z.enum(["engine", "host"]),
  voided: z.boolean(),
}).strict();

/** Strict, versioned-by-envelope validation for room snapshots restored from Redis. */
export const SessionSnapshotSchema = z.object({
  id: z.string(),
  hostId: z.string(),
  roomName: z.string(),
  roomCode: z.string(),
  phase: z.enum(["lobby", "running", "paused", "ended"]),
  quiz: QuizSchema.transform(resolveQuiz),
  players: z.record(z.string(), z.object({
    id: z.string(),
    displayName: z.string(),
    connected: z.boolean(),
    joinedAt: z.number(),
    lastSeenAt: z.number(),
  }).strict()),
  currentRoundIndex: z.number().int(),
  currentQuestionIndex: z.number().int(),
  questionRun: QuestionRunSchema.nullable(),
  ledger: z.array(LedgerEntrySchema),
  answerHistory: z.array(AttemptSchema.extend({ roundId: z.string(), questionId: z.string() }).strict()).optional(),
  revealHistory: z.array(z.object({
    roundId: z.string(),
    policy: z.enum(["immediate", "endOfRound", "endOfQuiz", "never"]),
    released: z.boolean(),
    view: RevealViewSchema,
  }).strict()).optional(),
  createdAt: z.number(),
  startedAt: z.number().nullable(),
  finishedAt: z.number().nullable(),
  revision: z.number().int(),
  tieBreakEligiblePlayerIds: z.array(z.string()).nullable().optional(),
  pauseStartedAt: z.number().nullable().optional(),
  pauseReason: z.enum(["host", "hostDisconnected"]).optional(),
  kickedPlayerIds: z.array(z.string()).optional(),
  tieBreakStalemate: z.boolean().optional(),
  winnerPlayerId: z.string().nullable().optional(),
}).strict();

export type SessionSnapshot = z.infer<typeof SessionSnapshotSchema>;
