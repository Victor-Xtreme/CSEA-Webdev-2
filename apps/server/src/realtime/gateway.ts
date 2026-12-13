import {
  ClientMessageSchema,
  type ClientMessage,
  type ErrorCode,
} from "@quizroom/schema";
import type { Command } from "@quizroom/engine";
import type { Room } from "../rooms/Room.js";

export type ConnectionIdentity =
  | { role: "player"; playerId: string }
  | { role: "host" }
  | { role: "spectator" | "display" };

export type DispatchResult =
  | { ok: true }
  | { ok: false; code: ErrorCode; message: string }
  | { ok: false; handled: false };

function toCommand(
  message: ClientMessage,
  identity: ConnectionIdentity,
): Command | null {
  if (message.type.startsWith("player.") && identity.role !== "player")
    throw new Error("Player identity required");
  if (message.type.startsWith("host.") && identity.role !== "host")
    throw new Error("Host identity required");

  switch (message.type) {
    case "player.answer":
      return {
        type: "answer.submit",
        playerId: (identity as Extract<ConnectionIdentity, { role: "player" }>)
          .playerId,
        ...message.data,
      };
    case "player.buzz":
      return {
        type: "buzz",
        playerId: (identity as Extract<ConnectionIdentity, { role: "player" }>)
          .playerId,
        ...message.data,
      };
    case "player.hintVote":
      return {
        type: "hint.vote",
        playerId: (identity as Extract<ConnectionIdentity, { role: "player" }>)
          .playerId,
        ...message.data,
      };
    case "player.pass":
      return {
        type: "turn.pass",
        playerId: (identity as Extract<ConnectionIdentity, { role: "player" }>)
          .playerId,
        ...message.data,
      };
    case "player.cancelTurn":
      return {
        type: "turn.cancel",
        playerId: (identity as Extract<ConnectionIdentity, { role: "player" }>)
          .playerId,
        ...message.data,
      };
    case "host.command":
      switch (message.data.command) {
        case "start":
          return { type: "game.start" };
        case "advance":
          return { type: "question.next" };
        case "pause":
          return { type: "game.pause" };
        case "resume":
          return { type: "game.resume" };
        case "skip":
          return { type: "question.skip", questionId: message.data.questionId ?? "" };
        case "end":
          return { type: "game.end" };
        case "cancelQuestion":
          return {
            type: "question.cancel",
            questionId: message.data.questionId,
          };
      }
      return null;
    case "host.kickPlayer":
      return { type: "player.kick", playerId: message.data.playerId };
    case "host.judgeAnswer":
      return {
        type: "judge.decide",
        playerId: message.data.playerId,
        correct: message.data.correct,
        questionId: message.data.questionId,
        submittedAt: message.data.submittedAt,
      };
    case "host.voidQuestion":
      return { type: "question.void", questionId: message.data.questionId };
    case "host.chooseNextTurn":
      return {
        type: "turn.hostPass",
        questionId: message.data.questionId,
        targetPlayerId: message.data.targetPlayerId,
      };
    case "host.adjustScore":
      return { type: "host.scoreAdjust", ...message.data };
    case "host.revealHint":
      return { type: "hint.forceReveal", ...message.data };
    case "host.resolveTiebreak":
      return {
        type: "tiebreak.resolve",
        winnerPlayerId: message.data.winnerPlayerId,
      };
    default:
      return null;
  }
}

export async function dispatchClientMessage(
  room: Room,
  raw: unknown,
  identity: ConnectionIdentity,
  expectedRevision?: number,
): Promise<DispatchResult> {
  const parsed = ClientMessageSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: "Invalid client message",
    };
  try {
    const command = toCommand(parsed.data, identity);
    if (!command) return { ok: false, handled: false };
    if (expectedRevision !== undefined) {
      const applied = await room.dispatchIfRevision(command, expectedRevision);
      if (!applied)
        return {
          ok: false,
          code: "CONFLICT",
          message: "Session changed; refresh the host view before retrying",
        };
    } else await room.dispatch(command);
    return { ok: true };
  } catch (error) {
    if (error instanceof Error && error.message === "Player identity required")
      return { ok: false, code: "FORBIDDEN", message: error.message };
    if (error instanceof Error && error.message === "Host identity required")
      return { ok: false, code: "FORBIDDEN", message: error.message };
    throw error;
  }
}
