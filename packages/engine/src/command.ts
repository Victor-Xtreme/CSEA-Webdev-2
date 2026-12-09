import type { ErrorCode, PlayerId, QuestionId } from "@quizroom/schema";

export type Command =
  | { type: "player.join"; playerId: PlayerId; displayName: string }
  | { type: "player.disconnect"; playerId: PlayerId }
  | { type: "player.reconnect"; playerId: PlayerId }
  | { type: "player.kick"; playerId: PlayerId }
  | { type: "game.start" }
  | { type: "game.pause" }
  | { type: "game.resume" }
  | { type: "game.end" }
  | { type: "question.next" }
  | { type: "question.cancel"; reason?: string }
  | {
      type: "answer.submit";
      playerId: PlayerId;
      answer: string | string[] | boolean | number;
    }
  | { type: "buzz"; playerId: PlayerId }
  | { type: "turn.pass"; playerId: PlayerId; targetPlayerId?: PlayerId }
  | { type: "turn.cancel"; playerId: PlayerId }
  | { type: "hint.vote"; playerId: PlayerId; hintIndex: number }
  | { type: "hint.forceReveal"; hintIndex?: number }
  | { type: "judge.decide"; playerId: PlayerId; correct: boolean }
  | {
      type: "host.scoreAdjust";
      playerId: PlayerId;
      points: number;
      reason: string;
    }
  | { type: "tiebreak.resolve"; winnerPlayerId?: PlayerId }
  | {
      type: "timer.fired";
      timerId: string;
      purpose: "question" | "turn" | "buzzClaim" | "buzzAnswer";
    };

export type Effect =
  | { type: "broadcast"; channel: "public" | "host" | "all"; event: string }
  | { type: "sendTo"; playerId: PlayerId; event: string }
  | {
      type: "scheduleTimer";
      id: string;
      at: number;
      purpose: "question" | "turn" | "buzzClaim" | "buzzAnswer";
    }
  | { type: "cancelTimer"; id: string }
  | { type: "persist" }
  | {
      type: "log";
      level: "info" | "warn";
      message: string;
      context?: Record<string, unknown>;
    }
  | {
      type: "protocolError";
      playerId: PlayerId;
      code: ErrorCode;
      message: string;
    };

export type RandomSource = () => number;

export function timerId(
  sessionId: string,
  questionId: QuestionId,
  purpose: string,
): string {
  return `${sessionId}:${questionId}:${purpose}`;
}
