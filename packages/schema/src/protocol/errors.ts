import { z } from "zod";

export const ErrorCodeSchema = z.enum([
  "BAD_REQUEST",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "ROOM_FULL",
  "ROOM_CLOSED",
  "ALREADY_SUBMITTED",
  "INVALID_ANSWER",
  "STALE_QUESTION",
  "NOT_ACCEPTING_ANSWERS",
  "INVALID_PHASE",
  "RATE_LIMITED",
  "CONFLICT",
  "INTERNAL",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;
export const ProtocolErrorSchema = z
  .object({
    code: ErrorCodeSchema,
    message: z.string().min(1).max(500),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type ProtocolError = z.infer<typeof ProtocolErrorSchema>;
