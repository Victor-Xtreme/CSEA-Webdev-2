import { z } from "zod";

export const PrivatePlayerViewSchema = z
  .object({
    playerId: z.string(),
    submitted: z.boolean(),
    result: z.enum(["correct", "incorrect", "pending"]).nullable(),
    points: z.number().nullable(),
    canAnswer: z.boolean(),
    canBuzz: z.boolean(),
    canPass: z.boolean(),
    canCancelQuestion: z.boolean(),
    canVoteHint: z.boolean(),
    optionOrder: z.array(z.string()).optional(),
    buzzPosition: z.number().int().nullable().optional(),
    isCurrentTurn: z.boolean().optional(),
    revealedHintIndexes: z.array(z.number().int()),
    hintVoteCounts: z.record(z.string(), z.number().int().nonnegative()),
  })
  .strict();
export type PrivatePlayerView = z.infer<typeof PrivatePlayerViewSchema>;
