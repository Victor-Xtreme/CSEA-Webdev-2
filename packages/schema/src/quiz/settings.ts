import { z } from "zod";
import { ScoringSchema } from "./scoring.js";

export const HintVotingSchema = z.object({
  ratio: z.number().gt(0).max(1).optional(),
  minVotes: z.number().int().min(1).optional(),
}).strict();

export const SettingsSchema = z.object({
  timeLimitSec: z.number().int().min(1).max(3600).optional(),
  shuffleOptions: z.boolean().optional(),
  scoring: ScoringSchema.optional(),
  hintVoting: HintVotingSchema.optional(),
}).strict();

export const BuzzConfigSchema = z.object({
  answerWindowSec: z.number().int().min(1).max(3600),
  lockoutAfterWrong: z.boolean().default(true),
}).strict();

export const TurnConfigSchema = z.object({
  order: z.enum(["sequential", "random"]),
  passTo: z.array(z.enum(["random", "selected"])),
  allowCancel: z.boolean(),
  /** -1 means passing continues until every eligible player has had a turn. */
  maxPasses: z.number().int().min(-1).max(100).default(-1),
  onAllPassed: z.enum(["reveal", "cancel"]),
  onWrong: z.enum(["pass", "close"]).default("pass"),
}).strict();

export type Settings = z.infer<typeof SettingsSchema>;
export type HintVoting = z.infer<typeof HintVotingSchema>;
export type BuzzConfig = z.infer<typeof BuzzConfigSchema>;
export type TurnConfig = z.infer<typeof TurnConfigSchema>;
