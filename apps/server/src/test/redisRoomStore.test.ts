import { randomUUID } from "node:crypto";
import Redis from "ioredis";
import { afterEach, describe, expect, it } from "vitest";
import { RedisRoomStore } from "../store/redisRoomStore.js";
import { testSession } from "./helpers.js";

const redisUrl = process.env.TEST_REDIS_URL;
const stores: RedisRoomStore[] = [];
const createdCodes: string[] = [];

afterEach(async () => {
  for (const code of createdCodes.splice(0)) {
    for (const store of stores) await store.delete(code);
  }
  await Promise.all(stores.splice(0).map((store) => store.close()));
});

describe("Redis room store", () => {
  it.skipIf(!redisUrl)("atomically claims names and restores versioned snapshots by owner", async () => {
    const firstRedis = new Redis(redisUrl!);
    const secondRedis = new Redis(redisUrl!);
    const owner = `redis-test-${randomUUID()}`;
    const first = new RedisRoomStore(firstRedis, owner);
    const second = new RedisRoomStore(secondRedis, `other-${owner}`);
    stores.push(first, second);
    const session = testSession({ roomCode: randomUUID(), hostId: owner, roomName: "same-name" });
    createdCodes.push(session.roomCode);

    expect(await first.registerRoom(session, owner)).toBe(true);
    expect(await second.registerRoom({ ...session, roomCode: randomUUID() }, `other-${owner}`)).toBe(false);
    expect((await first.list(owner)).map(({ roomCode }) => roomCode)).toContain(session.roomCode);
    expect(await second.list(`other-${owner}`)).toEqual([]);
    expect(await first.get(session.roomCode)).toMatchObject({ id: session.id, roomName: session.roomName });

    await first.delete(session.roomCode);
    const retry = { ...session, roomCode: randomUUID() };
    createdCodes.push(retry.roomCode);
    expect(await second.registerRoom(retry, `other-${owner}`)).toBe(true);
  });
});
