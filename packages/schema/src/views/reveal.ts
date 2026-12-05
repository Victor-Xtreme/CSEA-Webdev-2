import { z } from "zod";

export const RevealViewSchema = z.object({
  questionId: z.string(), 
  answer: z.union([z.string(), z.array(z.string()), z.boolean(), z.number()]),
  explanation: z.string().optional(),
  results: z.array(z.object({ 
    playerId: z.string(), 
    result: z.enum(["correct", "incorrect", "noAnswer", "pending"]), 
    points: z.number(), 
    elapsedMs: z.number().nullable() 
  }).strict()),
  revealedAt: z.number(),
}).strict();
export type RevealView = z.infer<typeof RevealViewSchema>;
