import { afterEach, describe, expect, it } from "vitest";
import { ServerMessageSchema } from "@quizroom/schema";
import { createRoomStore, resetRoomStore, useRoomStore } from "./store.js";

afterEach(resetRoomStore);

describe("room store", () => {
  it("stores the player identity and resume token from the server", () => {
    useRoomStore.getState().applyServerMessage(ServerMessageSchema.parse({
      type: "room.joined",
      data: { role: "player", playerId: "player-1", resumeToken: "resume-token", revision: 1 },
    }));

    expect(useRoomStore.getState()).toMatchObject({
      role: "player",
      playerId: "player-1",
      resumeToken: "resume-token",
    });
  });

  it("applies new public snapshots and ignores older revisions", () => {
    const view = (revision: number) => ({
      sessionId: "session-1", roomName: "test-room", revision, phase: "lobby", leaderboardVisible: true,
      round: null, question: null, players: [], answeredCount: 0, eligibleCount: 0, answeredPlayerIds: [], leaderboard: [], revealedAnswers: [],
    });
    for (const revision of [3, 2]) {
      useRoomStore.getState().applyServerMessage(ServerMessageSchema.parse({
        type: "view.public", data: { revision, view: view(revision) },
      }));
    }
    expect(useRoomStore.getState().publicView?.revision).toBe(3);
  });

  it("surfaces server protocol errors", () => {
    useRoomStore.getState().applyServerMessage(ServerMessageSchema.parse({
      type: "protocol.error", data: { code: "ROOM_FULL", message: "Room is full" },
    }));
    expect(useRoomStore.getState().error).toBe("Room is full");
  });

  it("supports independent room state for simultaneous client roles", () => {
    const player = createRoomStore();
    const display = createRoomStore();
    player.getState().setRoom("ABC234", "player");
    display.getState().setRoom("ABC234", "display");
    expect(player.getState().role).toBe("player");
    expect(display.getState().role).toBe("display");
  });
});
