import { describe, expect, it, vi } from "vitest";
import type { Room } from "../rooms/Room.js";
import { dispatchClientMessage } from "../realtime/gateway.js";

describe("dispatchClientMessage", () => {
  it("maps a player message using the authenticated player identity", async () => {
    const dispatch = vi.fn(async () => {});
    const room = { dispatch } as unknown as Room;
    const result = await dispatchClientMessage(
      room,
      {
        type: "player.answer",
        data: { questionId: "question-1", answer: true },
      },
      { role: "player", playerId: "p1" },
    );

    expect(result).toEqual({ ok: true });
    expect(dispatch).toHaveBeenCalledWith({
      type: "answer.submit",
      playerId: "p1",
      questionId: "question-1",
      answer: true,
    });
  });

  it("rejects player actions from a host identity", async () => {
    const dispatch = vi.fn(async () => {});
    const result = await dispatchClientMessage(
      { dispatch } as unknown as Room,
      {
        type: "player.buzz",
        data: { questionId: "question-1" },
      },
      { role: "host" },
    );

    expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("rejects malformed envelopes before dispatch", async () => {
    const dispatch = vi.fn(async () => {});
    const result = await dispatchClientMessage(
      { dispatch } as unknown as Room,
      { type: "player.answer", data: { answer: "missing question id" } },
      { role: "player", playerId: "p1" },
    );

    expect(result).toMatchObject({ ok: false, code: "BAD_REQUEST" });
    expect(dispatch).not.toHaveBeenCalled();
  });
});
