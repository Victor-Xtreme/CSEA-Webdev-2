import { describe, expect, it } from "vitest";
import { runSimulation } from "../../../../scripts/simulate-game.js";

describe("Phase 3 server simulation", () => {
  it("runs 50 players through scoring, reconnect, and concurrent-room isolation", async () => {
    const result = await runSimulation(50);

    expect(result).toMatchObject({
      bots: 50,
      rooms: 2,
      resumedMidQuestion: true,
      concurrentRoomRemainedIsolated: true,
    });
    expect(result.primaryScores).toHaveLength(50);
    expect(new Set(result.primaryScores)).toEqual(new Set([20]));
  }, 60_000);
});
