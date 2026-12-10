export interface ClockSample {
  sentAt: number;
  receivedAt: number;
  serverTime: number;
}

/** Estimates server time from ping/pong midpoints to avoid relying on the device clock. */
export class ClockSynchronizer {
  #offsetMs = 0;
  #samples: number[] = [];

  get offsetMs() {
    return this.#offsetMs;
  }

  now(localNow = Date.now()) {
    return localNow + this.#offsetMs;
  }

  observe({ sentAt, receivedAt, serverTime }: ClockSample) {
    const roundTrip = Math.max(0, receivedAt - sentAt);
    const midpoint = sentAt + roundTrip / 2;
    this.#samples.push(serverTime - midpoint);
    if (this.#samples.length > 5) this.#samples.shift();
    const sorted = [...this.#samples].sort((a, b) => a - b);
    this.#offsetMs = sorted[Math.floor(sorted.length / 2)] ?? 0;
    return this.#offsetMs;
  }
}

export function secondsRemaining(deadlineAt: number, localNow: number, serverOffsetMs: number) {
  return Math.max(0, Math.ceil((deadlineAt - (localNow + serverOffsetMs)) / 1000));
}
