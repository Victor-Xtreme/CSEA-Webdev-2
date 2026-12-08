import { z } from "zod";

export const PublicViewSchema = z
  .object({
    sessionId: z.string(),
    roomCode: z.string(),
    revision: z.number().int().nonnegative(),
    phase: z.enum(["lobby", "running", "paused", "ended"]),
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
    winnerPlayerId: z.string().nullable().optional(),
  })
  .strict();

export type PublicView = z.infer<typeof PublicViewSchema>;
