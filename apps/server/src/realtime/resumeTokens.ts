import { createHash, randomBytes } from "node:crypto";
import type Redis from "ioredis";

const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export interface ResumeTokenStore {
  put(hash: string, identity: { roomCode: string; playerId: string }): Promise<void>;
  get(hash: string): Promise<{ roomCode: string; playerId: string } | undefined>;
}

export class MemoryResumeTokenStore implements ResumeTokenStore {
  readonly #players = new Map<string, { roomCode: string; playerId: string }>();

  async put(hash: string, identity: { roomCode: string; playerId: string }) {
    this.#players.set(hash, identity);
  }

  async get(hash: string) {
    return this.#players.get(hash);
  }
}

export class RedisResumeTokenStore implements ResumeTokenStore {
  constructor(private readonly redis: Redis, private readonly ttlSeconds = 30 * 24 * 60 * 60) {}

  async put(hash: string, identity: { roomCode: string; playerId: string }) {
    await this.redis.set(`quizroom:v1:resume:${hash}`, JSON.stringify(identity), "EX", this.ttlSeconds);
  }

  async get(hash: string) {
    const raw = await this.redis.get(`quizroom:v1:resume:${hash}`);
    if (!raw) return undefined;
    try {
      const identity = JSON.parse(raw) as { roomCode?: unknown; playerId?: unknown };
      return typeof identity.roomCode === "string" && typeof identity.playerId === "string"
        ? { roomCode: identity.roomCode, playerId: identity.playerId }
        : undefined;
    } catch {
      return undefined;
    }
  }
}

export class ResumeTokens {
  constructor(private readonly store: ResumeTokenStore = new MemoryResumeTokenStore()) {}

  async issue(roomCode: string, playerId: string): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await this.store.put(digest(token), { roomCode, playerId });
    return token;
  }

  async resolve(token: string) {
    return this.store.get(digest(token));
  }
}
