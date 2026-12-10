import { describe, expect, it } from "vitest";
import { Room } from "../rooms/Room.js";
import { deferred, testSession } from "./helpers.js";

describe("Room", () => {
  it("serializes commands while effects are still running", async () => {
    const entered = deferred();
    const release = deferred();
    let calls = 0;
    const room = new Room(testSession(), async () => {
      calls++;
      if (calls === 1) {
        entered.resolve();
        await release.promise;
      }
    });

    const first = room.dispatch({
      type: "player.join",
      playerId: "p1",
      displayName: "One",
    });
    await entered.promise;
    const second = room.dispatch({
      type: "player.join",
      playerId: "p2",
      displayName: "Two",
    });

    expect(Object.keys(room.session.players)).toEqual(["p1"]);
    release.resolve();
    await Promise.all([first, second]);
    expect(Object.keys(room.session.players)).toEqual(["p1", "p2"]);
    expect(calls).toBe(2);
  });

  it("rejects dispatch after close", async () => {
    const room = new Room(testSession(), async () => {});
    await room.close();
    await expect(room.dispatch({ type: "game.start" })).rejects.toThrow(
      "Room is closed",
    );
  });
});
