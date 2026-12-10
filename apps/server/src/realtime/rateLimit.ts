type Bucket = { startedAt: number; count: number };

export class RateLimiter {
  readonly #buckets = new Map<string, Bucket>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  allow(key: string): boolean {
    const time = this.now();
    let bucket = this.#buckets.get(key);
    if (!bucket || time - bucket.startedAt >= this.windowMs) {
      bucket = { startedAt: time, count: 0 };
      this.#buckets.set(key, bucket);
    }
    if (bucket.count >= this.limit) return false;
    bucket.count++;
    return true;
  }

  prune() {
    const time = this.now();
    for (const [key, bucket] of this.#buckets)
      if (time - bucket.startedAt >= this.windowMs) this.#buckets.delete(key);
  }

  forget(key: string) {
    this.#buckets.delete(key);
  }
}
