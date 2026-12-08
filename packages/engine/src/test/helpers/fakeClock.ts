export class FakeClock {
  #now: number;
  constructor(startAt = 0) {
    this.#now = startAt;
  }
  now(): number {
    return this.#now;
  }
  advanceBy(milliseconds: number): number {
    if (milliseconds < 0)
      throw new RangeError("FakeClock cannot move backwards");
    this.#now += milliseconds;
    return this.#now;
  }
  advanceTo(epochMs: number): number {
    if (epochMs < this.#now)
      throw new RangeError("FakeClock cannot move backwards");
    this.#now = epochMs;
    return this.#now;
  }
}
