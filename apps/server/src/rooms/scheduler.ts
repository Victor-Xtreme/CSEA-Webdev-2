export type TimerCallback = () => void | Promise<void>;

export interface Scheduler {
  schedule(id: string, at: number, callback: TimerCallback): void;
  cancel(id: string): void;
  close(): void;
}

export class SystemScheduler implements Scheduler {
  readonly #timers = new Map<string, ReturnType<typeof setTimeout>>();

  schedule(id: string, at: number, callback: TimerCallback) {
    this.cancel(id);
    const fireWhenDue = () => {
      const remaining = at - Date.now();
      if (remaining > 0) {
        const retry = setTimeout(fireWhenDue, Math.max(1, Math.min(2_147_000_000, remaining)));
        this.#timers.set(id, retry);
        return;
      }
      this.#timers.delete(id);
      void callback();
    };
    const delay = Math.max(0, Math.min(2_147_000_000, at - Date.now()));
    const timer = setTimeout(fireWhenDue, delay);
    this.#timers.set(id, timer);
  }

  cancel(id: string) {
    const timer = this.#timers.get(id);
    if (timer) clearTimeout(timer);
    this.#timers.delete(id);
  }

  close() {
    for (const timer of this.#timers.values()) clearTimeout(timer);
    this.#timers.clear();
  }
}
