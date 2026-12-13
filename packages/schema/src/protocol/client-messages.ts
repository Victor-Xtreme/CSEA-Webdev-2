import { z } from "zod";

/** Typed envelope: `data` keeps its own schema type, so handlers get precise payload types. */
const message = <T extends string, D extends z.ZodType>(type: T, data: D) =>
  z
    .object({
      type: z.literal(type),
      requestId: z.uuid().optional(),
      data,
    })
    .strict();

/**
 * Every message about the question in play names that question, so a message that arrives late
 * (a slow connection, a resend after reconnecting) is refused with STALE_QUESTION instead of
 * landing on the next question.
 */
const questionId = z.string().min(1).max(128);
const playerId = z.string().min(1).max(128);

export const ClientMessageSchema = z.discriminatedUnion("type", [
  message(
    "room.join",
    z
      .object({
        hostId: z.string().min(1).max(100),
        roomName: z.string().min(1).max(64),
        displayName: z.string().min(1).max(40),
        role: z.enum(["player", "spectator", "display"]),
        resumeToken: z.string().optional(),
      })
      .strict(),
  ),
  message("room.resume", z.object({ resumeToken: z.string().min(16) }).strict()),

  // ---- player ----
  message(
    "player.answer",
    z
      .object({
        questionId,
        answer: z.union([z.string(), z.array(z.string()), z.boolean(), z.number().finite()]),
      })
      .strict(),
  ),
  message("player.buzz", z.object({ questionId }).strict()),
  message(
    "player.hintVote",
    z.object({ questionId, hintIndex: z.number().int().min(0) }).strict(),
  ),
  // Round-robin: the current player may pass; the host chooses who gets the next turn.
  message("player.pass", z.object({ questionId }).strict()),
  // Round-robin: cancel the question, when the round allows it.
  message("player.cancelTurn", z.object({ questionId }).strict()),

  // ---- host ----
  message(
    "host.createRoom",
    z.object({ quiz: z.unknown(), roomName: z.string().optional() }).strict(),
  ),
  message(
    "host.command",
    z
      .object({
        command: z.enum(["start", "advance", "pause", "resume", "skip", "end", "cancelQuestion"]),
        // Names the question a command is meant for. Required for skip and cancelQuestion.
        questionId: questionId.optional(),
        expectedRevision: z.number().int().optional(),
      })
      .strict()
      .superRefine((data, context) => {
        if ((data.command === "skip" || data.command === "cancelQuestion") && !data.questionId)
          context.addIssue({ code: "custom", path: ["questionId"], message: "questionId is required for this command" });
      }),
  ),
  message(
    "host.kickPlayer",
    z.object({ playerId, reason: z.string().max(200).optional() }).strict(),
  ),
  message(
    "host.judgeAnswer",
    z
      .object({
        playerId,
        questionId: questionId.optional(),
        submittedAt: z.number().optional(),
        correct: z.boolean(),
        expectedRevision: z.number().int().optional(),
      })
      .strict(),
  ),
  message("host.voidQuestion", z.object({ questionId, expectedRevision: z.number().int().optional() }).strict()),
  message("host.chooseNextTurn", z.object({ questionId, targetPlayerId: playerId.optional(), expectedRevision: z.number().int().optional() }).strict()),
  // Manual correction to a player's total. Appends a ledger entry; nothing is rewritten.
  message(
    "host.adjustScore",
    z
      .object({
        playerId,
        points: z.number().finite(),
        reason: z.string().min(1).max(200),
        expectedRevision: z.number().int().optional(),
      })
      .strict(),
  ),
  // Reveal the next hint (or a given one) without waiting for the vote.
  message(
    "host.revealHint",
    z
      .object({
        questionId: questionId.optional(),
        hintIndex: z.number().int().min(0).optional(),
        expectedRevision: z.number().int().optional(),
      })
      .strict(),
  ),
  // Settle a tie-break that nobody won. Omit the winner to end the game without one.
  message(
    "host.resolveTiebreak",
    z
      .object({
        winnerPlayerId: playerId.optional(),
        expectedRevision: z.number().int().optional(),
      })
      .strict(),
  ),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;
