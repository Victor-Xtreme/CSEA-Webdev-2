import { describe, expect, it } from "vitest";
import { ClientMessageSchema, ServerMessageSchema } from "../src/index.js";

const ok = (message: unknown) => ClientMessageSchema.safeParse(message).success;
const q = "q1";

describe("client messages", () => {
  it.each([
    { type: "player.answer", data: { questionId: q, answer: ["b"] } },
    { type: "player.answer", data: { questionId: q, answer: "text" } },
    { type: "player.answer", data: { questionId: q, answer: 42 } },
    { type: "player.answer", data: { questionId: q, answer: false } },
    { type: "player.buzz", data: { questionId: q } },
    { type: "player.hintVote", data: { questionId: q, hintIndex: 0 } },
    { type: "player.pass", data: { questionId: q } },
    { type: "host.chooseNextTurn", data: { questionId: q, targetPlayerId: "p2" } },
    { type: "player.cancelTurn", data: { questionId: q } },
    { type: "host.command", data: { command: "cancelQuestion", questionId: q } },
    { type: "host.command", data: { command: "advance" } },
    { type: "host.judgeAnswer", data: { playerId: "p1", correct: true } },
    { type: "host.adjustScore", data: { playerId: "p1", points: -3, reason: "late penalty" } },
    { type: "host.revealHint", data: {} },
    { type: "host.revealHint", data: { questionId: q, hintIndex: 1 } },
    { type: "host.resolveTiebreak", data: {} },
    { type: "host.resolveTiebreak", data: { winnerPlayerId: "p1" } },
  ])("accepts %j", (message) => {
    expect(ok(message)).toBe(true);
  });

  it.each([
    ["answer without a question id", { type: "player.answer", data: { answer: "x" } }],
    ["buzz without a question id", { type: "player.buzz", data: {} }],
    ["vote without a question id", { type: "player.hintVote", data: { hintIndex: 0 } }],
    ["pass without a question id", { type: "player.pass", data: {} }],
    ["cancel turn without a question id", { type: "player.cancelTurn", data: {} }],
    ["empty question id", { type: "player.buzz", data: { questionId: "" } }],
    ["adjustment without a reason", { type: "host.adjustScore", data: { playerId: "p1", points: 1 } }],
    ["adjustment with an empty reason", { type: "host.adjustScore", data: { playerId: "p1", points: 1, reason: "" } }],
    ["adjustment of NaN", { type: "host.adjustScore", data: { playerId: "p1", points: Number.NaN, reason: "x" } }],
    ["negative hint index", { type: "host.revealHint", data: { hintIndex: -1 } }],
    ["unknown field", { type: "player.buzz", data: { questionId: q, extra: 1 } }],
    ["unknown message", { type: "player.shout", data: {} }],
    ["non-uuid request id", { type: "player.buzz", requestId: "nope", data: { questionId: q } }],
  ])("rejects %s", (_name, message) => {
    expect(ok(message)).toBe(false);
  });

  it("accepts a uuid request id", () => {
    expect(ok({ type: "player.buzz", requestId: "123e4567-e89b-42d3-a456-426614174000", data: { questionId: q } })).toBe(true);
  });
});

describe("server messages", () => {
  it("carries the stale-question and invalid-answer codes", () => {
    for (const code of ["STALE_QUESTION", "INVALID_ANSWER"]) {
      expect(ServerMessageSchema.safeParse({ type: "protocol.error", data: { code, message: "x" } }).success).toBe(true);
    }
  });
  it("rejects an unknown error code", () => {
    expect(ServerMessageSchema.safeParse({ type: "protocol.error", data: { code: "NOPE", message: "x" } }).success).toBe(false);
  });
});
