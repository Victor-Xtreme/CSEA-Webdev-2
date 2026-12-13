import { z } from "zod";
import { RevealViewSchema } from "./reveal.js";

export const PublicViewSchema = z
  .object({
    sessionId: z.string(),
    roomName: z.string(),
    revision: z.number().int().nonnegative(),
    phase: z.enum(["lobby", "running", "paused", "ended"]),
    leaderboardVisible: z.boolean(),
    round: z
      .object({
        id: z.string(),
        title: z.string(),
        index: z.number().int(),
        total: z.number().int(),
      })
      .strict()
      .nullable(),
    question: z
      .object({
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
        index: z.number().int(),
        total: z.number().int(),
        /** Which kind of round this question belongs to. */
        segment: z.enum(["everyone", "buzzer", "roundRobin"]),
        /** True for a tie-break question. */
        tiebreak: z.boolean(),
        /** Base points at stake right now: for a round-robin question this reflects the current pass depth. */
        // Named ifCorrect / ifIncorrect so no public key is ever called "correct" (the leak test looks for that).
        stakes: z.object({ ifCorrect: z.number(), ifIncorrect: z.number() }).strict(),
        /** Round-robin only: whose turn it is. */
        turn: z
          .object({
            playerId: z.string(),
            passCount: z.number().int().nonnegative(),
            maxPasses: z.number().int().min(-1),
            passTo: z.array(z.enum(["random", "selected"])),
            allowCancel: z.boolean(),
            awaitingHostPass: z.boolean(),
          })
          .strict()
          .nullable(),
        /** Buzzer only: who has the floor, and who is locked out of this question. */
        buzz: z
          .object({
            claimedBy: z.string().nullable(),
            lockedOut: z.array(z.string()),
          })
          .strict()
          .nullable(),
        /** Authored hints, votes so far for the next one, and votes needed to reveal it. */
        hintProgress: z
          .object({
            total: z.number().int().nonnegative(),
            votes: z.number().int().nonnegative(),
            needed: z.number().int().nonnegative(),
          })
          .strict(),
        content: z
          .object({
            questionId: z.string(),
            prompt: z
              .object({
                text: z.string(),
                image: z
                  .object({
                    url: z.string(),
                    description: z.string(),
                  })
                  .strict()
                  .optional(),
              })
              .strict(),
            type: z.enum(["mcq", "text", "trueFalse", "numeric"]),
            multiple: z.boolean().optional(),
            options: z
              .array(
                z
                  .object({
                    id: z.string(),
                    text: z.string(),
                  })
                  .strict(),
              )
              .optional(),
            hints: z.array(
              z
                .object({
                  index: z.number().int(),
                  text: z.string(),
                })
                .strict(),
            ),
          })
          .strict(),
        /** When answers are accepted from. Later than "now" while an image question is loading. */
        openedAt: z.number(),
        deadlineAt: z.number().nullable(),
      })
      .strict()
      .nullable(),
    players: z.array(
      z
        .object({
          id: z.string(),
          displayName: z.string(),
          connected: z.boolean(),
        })
        .strict(),
    ),
    answeredCount: z.number().int().nonnegative(),
    eligibleCount: z.number().int().nonnegative(),
    answeredPlayerIds: z.array(z.string()),
    leaderboard: z.array(
      z
        .object({
          playerId: z.string(),
          displayName: z.string(),
          points: z.number(),
          rank: z.number().int(),
        })
        .strict(),
    ),
    revealedAnswer: z
      .union([z.string(), z.array(z.string()), z.boolean(), z.number()])
      .optional(),
    revealedAnswers: z.array(RevealViewSchema),
    winnerPlayerId: z.string().nullable().optional(),
  })
  .strict();

export type PublicView = z.infer<typeof PublicViewSchema>;
