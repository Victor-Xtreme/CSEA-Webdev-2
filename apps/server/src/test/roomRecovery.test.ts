import { describe, expect, it } from "vitest";
import type { Effect } from "@quizroom/engine";
import { RoomManager } from "../rooms/RoomManager.js";
import { MemoryRoomStore } from "../store/types.js";
import { testSession } from "./helpers.js";

describe("room recovery", () => {
  it("rebuilds the active timer and clears dead player connections from a snapshot", async () => {
    const store = new MemoryRoomStore();
    const scheduled: Effect[] = [];
    const runEffects = async (session: ReturnType<typeof testSession>, effects: Effect[]) => {
      for (const effect of effects) {
        if (effect.type === "persist") await store.put(session);
        if (effect.type === "scheduleTimer") scheduled.push(effect);
      }
    };
    const first = new RoomManager(store, runEffects, () => 1_000, () => 0, { ownerId: "node-test", cleanupIntervalMs: 60_000 });
    await first.ready();
    const session = await first.create(testSession().quiz, "recover-host", "recover-room");
    const room = first.get(session.roomCode)!;
    await room.dispatch({ type: "player.join", playerId: "recover-player", displayName: "Player" });
    await room.dispatch({ type: "game.start" });
    expect(room.session.phase).toBe("running");
    expect(scheduled.some((effect) => effect.type === "scheduleTimer")).toBe(true);
    const storedRevision = (await store.get(session.roomCode))!.revision;

    const restoredTimers: Effect[] = [];
    const second = new RoomManager(store, async (restoredSession, effects) => {
      for (const effect of effects) {
        if (effect.type === "persist") await store.put(restoredSession);
        if (effect.type === "scheduleTimer") restoredTimers.push(effect);
      }
    }, () => 2_000, () => 0, { ownerId: "node-test", cleanupIntervalMs: 60_000 });
    await second.ready();

    const restored = second.get(session.roomCode);
    expect(restored?.session.phase).toBe("paused");
    expect(restored?.session.pauseReason).toBe("hostDisconnected");
    expect(restored?.session.players["recover-player"]?.connected).toBe(false);
    expect(restored?.session.revision).toBe(storedRevision + 2);
    expect(restored?.session.questionRun?.remainingMs).toBeGreaterThan(0);
    await restored!.dispatch({ type: "game.resume" });
    expect(restored?.session.phase).toBe("running");
    expect(restoredTimers.some((effect) => effect.type === "scheduleTimer" && effect.purpose === "question")).toBe(true);

    first.close();
    second.close();
  });
});
