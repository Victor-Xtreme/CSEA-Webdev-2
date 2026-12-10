import { describe, expect, it, vi } from "vitest";
import { createEffectRunner } from "../effects/runEffects.js";
import type { RealtimeHub } from "../effects/runEffects.js";
import type { Scheduler } from "../rooms/scheduler.js";
import type { RoomStore } from "../store/types.js";
import { testSession } from "./helpers.js";

describe("createEffectRunner", () => {
  it("routes snapshots to the right audiences and persists state", async () => {
    const hub: RealtimeHub = {
      publishPublic: vi.fn(),
      publishHost: vi.fn(),
      publishPlayer: vi.fn(),
      publishRoom: vi.fn(),
    };
    const store: RoomStore = {
      get: vi.fn(async () => undefined),
      put: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
      list: vi.fn(async () => []),
    };
    const scheduler: Scheduler = {
      schedule: vi.fn(),
      cancel: vi.fn(),
      close: vi.fn(),
    };
    const session = testSession({
      revision: 7,
      players: {
        p1: {
          id: "p1",
          displayName: "One",
          connected: true,
          joinedAt: 1,
          lastSeenAt: 1,
        },
        p2: {
          id: "p2",
          displayName: "Two",
          connected: false,
          joinedAt: 2,
          lastSeenAt: 2,
        },
      },
    });
    const runEffects = createEffectRunner({
      store,
      scheduler,
      hub,
      now: () => 20,
    });

    await runEffects(
      session,
      [
        { type: "broadcast", channel: "public", event: "view.public" },
        { type: "broadcast", channel: "host", event: "view.host" },
        { type: "broadcast", channel: "players", event: "view.private" },
        { type: "persist" },
      ],
      vi.fn(async () => {}),
    );

    expect(hub.publishPublic).toHaveBeenCalledWith(
      "ABC234",
      expect.objectContaining({
        type: "view.public",
        data: { revision: 7, view: expect.any(Object) },
      }),
    );
    expect(hub.publishHost).toHaveBeenCalledWith(
      "ABC234",
      expect.objectContaining({ type: "view.host" }),
    );
    expect(hub.publishPlayer).toHaveBeenCalledTimes(1);
    expect(hub.publishPlayer).toHaveBeenCalledWith(
      "ABC234",
      "p1",
      expect.objectContaining({ type: "view.private" }),
    );
    expect(store.put).toHaveBeenCalledWith(session);
  });

  it("schedules timer effects as engine commands", async () => {
    let callback: (() => void | Promise<void>) | undefined;
    const scheduler: Scheduler = {
      schedule: vi.fn((_id, _at, fn) => {
        callback = fn;
      }),
      cancel: vi.fn(),
      close: vi.fn(),
    };
    const dispatch = vi.fn(async () => {});
    const runEffects = createEffectRunner({
      store: {
        get: async () => undefined,
        put: async () => {},
        delete: async () => {},
        list: async () => [],
      },
      scheduler,
      hub: {
        publishPublic() {},
        publishHost() {},
        publishPlayer() {},
        publishRoom() {},
      },
    });

    await runEffects(
      testSession(),
      [{ type: "scheduleTimer", id: "timer-1", at: 100, purpose: "question" }],
      dispatch,
    );
    await callback?.();

    expect(dispatch).toHaveBeenCalledWith({
      type: "timer.fired",
      timerId: "timer-1",
      purpose: "question",
    });
  });
});
