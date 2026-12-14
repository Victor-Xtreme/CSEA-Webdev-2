import type { ErrorCode, PlayerId, QuestionId } from "@quizroom/schema";

export type Command =
  | { type: "player.join"; playerId: PlayerId; displayName: string }
  | { type: "player.disconnect"; playerId: PlayerId }
  | { type: "player.reconnect"; playerId: PlayerId }
  | { type: "player.kick"; playerId: PlayerId }
  | { type: "game.start" }
  | { type: "game.pause"; reason?: "host" | "hostDisconnected" }
  | { type: "game.resume" }
  | { type: "runtime.restore" }
  | { type: "game.end" }
  | { type: "question.next" }
  | { type: "question.skip"; questionId: QuestionId }
  | { type: "question.cancel"; questionId?: QuestionId; reason?: string }
  | {
      type: "answer.submit";
      playerId: PlayerId;
      questionId: QuestionId;
      answer: string | string[] | boolean | number;
    }
  | { type: "buzz"; playerId: PlayerId; questionId: QuestionId }
  | {
      type: "turn.pass";
      playerId: PlayerId;
      questionId: QuestionId;
    }
  | { type: "turn.hostPass"; questionId: QuestionId; targetPlayerId?: PlayerId }
  | { type: "turn.cancel"; playerId: PlayerId; questionId: QuestionId }
  | {
      type: "hint.vote";
      playerId: PlayerId;
      questionId: QuestionId;
      hintIndex: number;
    }
  | { type: "hint.forceReveal"; questionId?: QuestionId; hintIndex?: number }
  | {
      type: "judge.decide";
      playerId: PlayerId;
      questionId?: QuestionId;
      submittedAt?: number;
      correct: boolean;
    }
  | { type: "question.void"; questionId: QuestionId }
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

/**
 * What the server must send after a state change. Every broadcast is a projection of the new state:
 * - view.public:  the public view, to players, spectators and the display
 * - view.host:    the host view, to the host
 * - view.private: each connected player's own private view, one per player
 * - view.reveal:  the reveal view, to everyone, when a question is revealed
 */
export type Effect =
  | { type: "broadcast"; channel: "public"; event: "view.public" }
  | { type: "broadcast"; channel: "host"; event: "view.host" }
  | { type: "broadcast"; channel: "players"; event: "view.private" }
  | { type: "broadcast"; channel: "all"; event: "view.reveal"; questionId?: QuestionId }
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
