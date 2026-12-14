import type { Command, Effect, RandomSource } from "@quizroom/engine";
import type { Session } from "@quizroom/schema";
import { reduce } from "@quizroom/engine";

export type EffectHandler = (
  session: Session,
  effects: Effect[],
  dispatch: (command: Command) => Promise<void>,
) => Promise<void>;

export class Room {
  #session: Session;
  #queue: Promise<void> = Promise.resolve();
  #closed = false;
  #pendingCommands = 0;

  constructor(
    session: Session,
    private readonly runEffects: EffectHandler,
    private readonly now: () => number = Date.now,
    private readonly random: RandomSource = Math.random,
  ) {
    this.#session = session;
  }

  get session(): Session {
    return this.#session;
  }

  get queueDepth(): number {
    return this.#pendingCommands;
  }

  dispatch(command: Command): Promise<void> {
    return this.#enqueue(command).then(() => undefined);
  }

  dispatchIfRevision(
    command: Command,
    expectedRevision: number,
  ): Promise<boolean> {
    return this.#enqueue(command, expectedRevision);
  }

  #enqueue(command: Command, expectedRevision?: number): Promise<boolean> {
    if (this.#closed) return Promise.reject(new Error("Room is closed"));
    this.#pendingCommands++;
    const task = this.#queue.then(async () => {
      if (
        expectedRevision !== undefined &&
        expectedRevision !== this.#session.revision
      )
        return false;
      const result = reduce(this.#session, command, this.now(), this.random);
      this.#session = result.session;
      await this.runEffects(this.#session, result.effects, (next) =>
        this.dispatch(next),
      );
      return true;
    }).finally(() => { this.#pendingCommands--; });
    this.#queue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  async idle(): Promise<void> {
    await this.#queue;
  }

  async close(): Promise<void> {
    await this.idle();
    this.#closed = true;
  }
}
