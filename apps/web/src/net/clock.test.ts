import { describe, expect, it } from "vitest";
import { ClockSynchronizer, secondsRemaining } from "./clock.js";

describe("ClockSynchronizer", () => {
  it("estimates server offset from the request midpoint", () => {
    const clock = new ClockSynchronizer();
    expect(clock.observe({ sentAt: 100, receivedAt: 140, serverTime: 170 })).toBe(50);
    expect(clock.now(200)).toBe(250);
  });

  it("uses a median of recent samples to discard a delayed ping", () => {
    const clock = new ClockSynchronizer();
    clock.observe({ sentAt: 0, receivedAt: 20, serverTime: 110 });
    clock.observe({ sentAt: 100, receivedAt: 120, serverTime: 210 });
    expect(clock.observe({ sentAt: 200, receivedAt: 220, serverTime: 1000 })).toBe(100);
  });

  it("counts down against estimated server time and clamps at zero", () => {
    expect(secondsRemaining(20_000, 10_000, 2_000)).toBe(8);
    expect(secondsRemaining(20_000, 30_000, 2_000)).toBe(0);
  });
});
