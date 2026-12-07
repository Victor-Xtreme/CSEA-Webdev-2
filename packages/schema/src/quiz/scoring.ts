import { z } from "zod";

export const SpeedScoringSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("none") }).strict(),
  z
    .object({
      mode: z.literal("timeDecay"),
      minFraction: z.number().min(0).max(1),
    })
    .strict(),
  z
    .object({
      mode: z.literal("rank"),
      multipliers: z.array(z.number().min(0).max(1)).min(1),
      rest: z.number().min(0).max(1),
    })
    .strict(),
]);

export const PassScoringSchema = z
  .object({
    correctDelta: z.number(),
    incorrectDelta: z.number(),
    minCorrect: z.number().optional(),
    maxIncorrect: z.number().optional(),
  })
  .strict();

export const ScoringSchema = z
  .object({
    correct: z.number().optional(),
    incorrect: z.number().optional(),
    noAnswer: z.number().optional(),
    speed: SpeedScoringSchema.optional(),
    onPass: PassScoringSchema.optional(),
  })
  .strict();

export type SpeedScoring = z.infer<typeof SpeedScoringSchema>;
export type Scoring = z.infer<typeof ScoringSchema>;
