import { z } from "zod";
import { PublicViewSchema } from "./public.js";

const AnswerValueSchema = z.union([z.string(), z.array(z.string()), z.boolean(), z.number()]);

export const HostViewSchema = z
  .object({
    public: PublicViewSchema,
    leaderboard: z.array(z.object({
      playerId: z.string(),
      displayName: z.string(),
      points: z.number(),
      rank: z.number().int(),
    }).strict()),
    voidedQuestionIds: z.array(z.string()),
    session: z
      .object({
        id: z.string(),
        phase: z.string(),
        currentRoundIndex: z.number().int(),
        currentQuestionIndex: z.number().int(),
        revision: z.number().int(),
        startedAt: z.number().nullable(),
        finishedAt: z.number().nullable(),
        tieBreakStalemate: z.boolean(),
        tieBreakEligiblePlayerIds: z.array(z.string()),
        winnerPlayerId: z.string().nullable(),
      })
      .strict(),
    players: z.array(
      z
        .object({
          id: z.string(),
          displayName: z.string(),
          connected: z.boolean(),
          kicked: z.boolean(),
          joinedAt: z.number(),
          lastSeenAt: z.number(),
        })
        .strict(),
    ),
    answerHistory: z.array(z.object({
      playerId: z.string(),
      roundId: z.string(),
      roundTitle: z.string(),
      questionId: z.string(),
      questionPrompt: z.string(),
      answer: AnswerValueSchema,
      result: z.enum(["correct", "incorrect", "pending"]),
      elapsedMs: z.number(),
      submittedAt: z.number(),
      passDepth: z.number().int().nonnegative().optional(),
      points: z.number().optional(),
    }).strict()),
    questionRun: z
      .object({
        roundId: z.string(),
        questionId: z.string(),
        phase: z.enum(["preparing", "open", "closed", "revealed", "cancelled"]),
        segmentPhase: z
          .enum([
            "answering",
            "buzzing",
            "buzzClaiming",
            "buzzAnswering",
            "turn",
            "judging",
          ])
          .nullable(),
        openedAt: z.number(),
        deadlineAt: z.number().nullable(),
        hardDeadlineAt: z.number().nullable().optional(),
        hardRemainingMs: z.number().nullable().optional(),
        buzzClaimDeadlineAt: z.number().nullable().optional(),
        buzzClaimRemainingMs: z.number().nullable().optional(),
        remainingMs: z.number().nullable().optional(),
        attempts: z.record(
          z.string(),
          z
            .object({
              playerId: z.string(),
              submittedAt: z.number(),
              answer: z.union([
                z.string(),
                z.array(z.string()),
                z.boolean(),
                z.number(),
              ]),
              result: z.enum(["correct", "incorrect", "pending"]),
              elapsedMs: z.number(),
              passDepth: z.number().int().nonnegative().optional(),
              points: z.number().optional(),
            })
            .strict(),
        ),
        eligiblePlayerIds: z.array(z.string()),
        buzzQueue: z.array(z.string()),
        currentPlayerId: z.string().nullable(),
        passCount: z.number().int(),
        servedPlayerIds: z.array(z.string()).optional(),
        awaitingHostPass: z.boolean().optional(),
        lockedOutPlayerIds: z.array(z.string()).optional(),
        correctRank: z.number().int().optional(),
        winnerPlayerId: z.string().nullable().optional(),
        isTiebreak: z.boolean().optional(),
        hintVotes: z.record(z.string(), z.array(z.string())),
        revealedHintIndexes: z.array(z.number().int()),
      })
      .strict()
      .nullable(),
    ledger: z.array(
      z
        .object({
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
        })
        .strict(),
    ),
    controls: z
      .object({
        canStart: z.boolean(),
        canAdvance: z.boolean(),
        canSkip: z.boolean(),
        canPause: z.boolean(),
        canResume: z.boolean(),
        canCancelQuestion: z.boolean(),
        canResolveTiebreak: z.boolean(),
      })
      .strict(),
  })
  .strict();
export type HostView = z.infer<typeof HostViewSchema>;
