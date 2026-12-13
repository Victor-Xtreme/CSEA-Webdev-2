import { z } from "zod";
import { BuzzConfigSchema, SettingsSchema, TurnConfigSchema } from "./settings.js";

export const PromptSchema = z.object({
  text: z.string().min(1).max(10000),
  image: z.object({ url: z.url().startsWith("https://"), description: z.string().min(1).max(1000) }).strict().optional(),
}).strict();

const QuestionBase = z.object({
  id: z.string().min(1).max(128),
  prompt: PromptSchema,
  hints: z.array(z.string().min(1).max(2000)).max(32).optional(),
  settings: SettingsSchema.optional(),
});

export const QuestionSchema = z.discriminatedUnion("type", [
  QuestionBase.extend({
    type: z.literal("mcq"),
    options: z.array(z.object({
      id: z.string().min(1).max(128),
      text: z.string().min(1).max(2000),
      pinned: z.boolean().optional()
    }).strict()).min(2).max(100),
    correct: z.array(z.string().min(1).max(128)).min(1),
  }).strict(),
  QuestionBase.extend({ type: z.literal("trueFalse"), correct: z.boolean() }).strict(),
  QuestionBase.extend({
    type: z.literal("text"),
    accepted: z.array(z.string().min(1).max(1000)).min(1).max(100),
    match: z.object({
      ignoreCase: z.boolean().optional(),
      ignoreWhitespace: z.boolean().optional(),
      ignorePunctuation: z.boolean().optional(),
      ignoreArticles: z.boolean().optional()
    }).strict().optional(),
    judge: z.enum(["auto", "host"]).default("auto"),
  }).strict(),
  QuestionBase.extend({
    type: z.literal("numeric"),
    correct: z.number(),
    tolerance: z.object({
      mode: z.enum(["absolute", "percent"]),
      value: z.number().min(0)
    }).strict().optional(),
  }
  ).strict(),
]);

const RoundBase = z.object({
  id: z.string().min(1).max(128),
  title: z.string().min(1).max(300),
  tiebreak: z.boolean().optional(),
  /** When players and spectators may see answer keys and verdicts for this round. */
  revealAnswers: z.enum(["immediate", "endOfRound", "endOfQuiz", "never"]).optional(),
  defaults: SettingsSchema.optional(),
  questions: z.array(QuestionSchema).min(1).max(500),
});

export const RoundSchema = z.discriminatedUnion("segment", [
  RoundBase.extend({ segment: z.literal("everyone"), closeWhenAllAnswered: z.boolean().default(true) }).strict(),
  RoundBase.extend({ segment: z.literal("buzzer"), buzz: BuzzConfigSchema }).strict(),
  RoundBase.extend({ segment: z.literal("roundRobin"), turn: TurnConfigSchema }).strict(),
]);

export const QuizSchema = z.object({
  schemaVersion: z.literal(1),
  title: z.string().min(1).max(300),
  description: z.string().max(10000).optional(),
  language: z.string().min(2).max(35).optional(),
  /** Whether public clients receive the leaderboard during and after the game. */
  showLeaderboard: z.boolean().optional(),
  defaults: SettingsSchema.optional(),
  rounds: z.array(RoundSchema).min(1).max(100),
}).strict();

export type Prompt = z.infer<typeof PromptSchema>;
export type Question = z.infer<typeof QuestionSchema>;
export type Round = z.infer<typeof RoundSchema>;
export type Quiz = z.infer<typeof QuizSchema>;
