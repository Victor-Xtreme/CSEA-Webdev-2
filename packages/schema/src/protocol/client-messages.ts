import { z } from "zod";

const message = <T extends string>(type: T, data: z.ZodTypeAny) =>
  z
    .object({
      type: z.literal(type),
      requestId: z.string().uuid().optional(),
      data,
    })
    .strict();

export const ClientMessageSchema = z.discriminatedUnion("type", [
  message(
    "room.join",
    z
      .object({
        roomCode: z.string(),
        displayName: z.string().min(1).max(40),
        role: z.enum(["player", "spectator", "display"]),
        resumeToken: z.string().optional(),
      })
      .strict(),
  ),
  message(
    "room.resume",
    z.object({ resumeToken: z.string().min(16) }).strict(),
  ),
  message(
    "player.answer",
    z
      .object({
        answer: z.union([
          z.string(),
          z.array(z.string()),
          z.boolean(),
          z.number().finite(),
        ]),
      })
      .strict(),
  ),
  message("player.buzz", z.object({}).strict()),
  message(
    "player.hintVote",
    z.object({ hintIndex: z.number().int().min(0) }).strict(),
  ),
  message(
    "host.createRoom",
    z.object({ quiz: z.unknown(), roomCode: z.string().optional() }).strict(),
  ),
  message(
    "host.command",
    z
      .object({
        command: z.enum([
          "start",
          "advance",
          "pause",
          "resume",
          "end",
          "cancelQuestion",
        ]),
        expectedRevision: z.number().int().optional(),
      })
      .strict(),
  ),
  message(
    "host.kickPlayer",
    z
      .object({ playerId: z.string(), reason: z.string().max(200).optional() })
      .strict(),
  ),
  message(
    "host.judgeAnswer",
    z
      .object({
        playerId: z.string(),
        correct: z.boolean(),
        expectedRevision: z.number().int().optional(),
      })
      .strict(),
  ),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;
