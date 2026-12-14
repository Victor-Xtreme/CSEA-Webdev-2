import type Redis from "ioredis";
import { SessionSnapshotSchema, type Session } from "@quizroom/schema";
import type { RoomStore } from "./types.js";

const ROOT = "quizroom:v1";
const sessionKey = (roomCode: string) => `${ROOT}:room:${roomCode}`;
const roomRegistryKey = (roomCode: string) => `${ROOT}:registry:${roomCode}`;
const ownerRoomsKey = (ownerId: string) => `${ROOT}:owner:${ownerId}:rooms`;
const roomNamesKey = (hostId: string) => `${ROOT}:host:${hostId}:room-names`;
const roomNameKey = (hostId: string, roomName: string) =>
  `${roomNamesKey(hostId)}:${Buffer.from(roomName.trim().toLowerCase()).toString("base64url")}`;

type StoredSnapshot = { version: 1; ownerId: string; session: unknown };

/** Redis stores the current recoverable room state and the cross-instance room-name lock. */
export class RedisRoomStore implements RoomStore {
  constructor(private readonly redis: Redis, private readonly defaultOwnerId: string) {}

  async get(roomCode: string): Promise<Session | undefined> {
    const raw = await this.redis.get(sessionKey(roomCode));
    if (!raw) return undefined;
    try {
      const envelope = JSON.parse(raw) as StoredSnapshot;
      if (envelope.version !== 1) return undefined;
      const parsed = SessionSnapshotSchema.safeParse(envelope.session);
      return parsed.success ? parsed.data as Session : undefined;
    } catch {
      return undefined;
    }
  }

  async put(session: Session): Promise<void> {
    const snapshot: StoredSnapshot = { version: 1, ownerId: this.defaultOwnerId, session };
    await this.redis.multi()
      .set(sessionKey(session.roomCode), JSON.stringify(snapshot))
      .sadd(`${ROOT}:rooms`, session.roomCode)
      .sadd(ownerRoomsKey(this.defaultOwnerId), session.roomCode)
      .exec();
  }

  async registerRoom(session: Session, ownerId: string): Promise<boolean> {
    const result = await this.redis.eval(
      "if redis.call('SET', KEYS[1], ARGV[1], 'NX') then redis.call('SET', KEYS[2], ARGV[2]); redis.call('SET', KEYS[3], ARGV[3]); redis.call('SADD', KEYS[4], ARGV[4]); redis.call('SADD', KEYS[5], ARGV[4]); return 1 else return 0 end",
      5,
      roomNameKey(session.hostId, session.roomName),
      sessionKey(session.roomCode),
      roomRegistryKey(session.roomCode),
      `${ROOT}:rooms`,
      ownerRoomsKey(ownerId),
      `${session.roomCode}\n${ownerId}`,
      JSON.stringify({ version: 1, ownerId, session } satisfies StoredSnapshot),
      JSON.stringify({ hostId: session.hostId, roomName: session.roomName, ownerId }),
      session.roomCode,
    );
    return result === 1;
  }

  async delete(roomCode: string): Promise<void> {
    const raw = await this.redis.get(sessionKey(roomCode));
    let ownerId = this.defaultOwnerId;
    let session: Session | undefined;
    let registry: { hostId: string; roomName: string; ownerId?: string } | undefined;
    if (raw) {
      try {
        const envelope = JSON.parse(raw) as StoredSnapshot;
        ownerId = envelope.ownerId || ownerId;
        const parsed = SessionSnapshotSchema.safeParse(envelope.session);
        if (parsed.success) session = parsed.data as Session;
      } catch { /* The room key still must be deleted if its snapshot is corrupt. */ }
    }
    const registryRaw = await this.redis.get(roomRegistryKey(roomCode));
    if (registryRaw) {
      try {
        const parsed = JSON.parse(registryRaw) as { hostId?: unknown; roomName?: unknown; ownerId?: unknown };
        if (typeof parsed.hostId === "string" && typeof parsed.roomName === "string")
          registry = {
            hostId: parsed.hostId,
            roomName: parsed.roomName,
            ...(typeof parsed.ownerId === "string" ? { ownerId: parsed.ownerId } : {}),
          };
      } catch { /* Corrupt metadata cannot prevent the snapshot from being removed. */ }
    }
    const transaction = this.redis.multi()
      .del(sessionKey(roomCode))
      .del(roomRegistryKey(roomCode))
      .srem(`${ROOT}:rooms`, roomCode)
      .srem(ownerRoomsKey(registry?.ownerId ?? ownerId), roomCode);
    const roomIdentity = registry ?? (session && { hostId: session.hostId, roomName: session.roomName });
    if (roomIdentity) {
      transaction.eval(
        "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
        1,
        roomNameKey(roomIdentity.hostId, roomIdentity.roomName),
        `${roomCode}\n${registry?.ownerId ?? ownerId}`,
      );
    }
    await transaction.exec();
  }

  async list(ownerId?: string): Promise<Session[]> {
    const codes = ownerId
      ? await this.redis.smembers(ownerRoomsKey(ownerId))
      : await this.redis.smembers(`${ROOT}:rooms`);
    if (!codes.length) return [];
    const values = await this.redis.mget(...codes.map(sessionKey));
    const sessions: Session[] = [];
    for (let index = 0; index < values.length; index++) {
      const raw = values[index];
      if (!raw) {
        await this.redis.srem(`${ROOT}:rooms`, codes[index]!);
        if (ownerId) await this.redis.srem(ownerRoomsKey(ownerId), codes[index]!);
        continue;
      }
      try {
        const envelope = JSON.parse(raw) as StoredSnapshot;
        if (envelope.version !== 1 || (ownerId && envelope.ownerId !== ownerId)) continue;
        const parsed = SessionSnapshotSchema.safeParse(envelope.session);
        if (!parsed.success) {
          console.warn("Ignoring invalid Redis room snapshot", { roomCode: codes[index], issues: parsed.error.issues });
          await this.delete(codes[index]!);
          continue;
        }
        sessions.push(parsed.data as Session);
      } catch (error) {
        console.warn("Ignoring unreadable Redis room snapshot", { roomCode: codes[index], error: String(error) });
        await this.delete(codes[index]!);
      }
    }
    return sessions;
  }

  async claimRoomName(hostId: string, roomName: string, roomCode: string, ownerId: string): Promise<boolean> {
    const result = await this.redis.set(
      roomNameKey(hostId, roomName),
      `${roomCode}\n${ownerId}`,
      "NX",
    );
    if (result !== "OK") return false;
    await this.redis.multi()
      .set(roomRegistryKey(roomCode), JSON.stringify({ hostId, roomName, ownerId }))
      .sadd(ownerRoomsKey(ownerId), roomCode)
      .sadd(`${ROOT}:rooms`, roomCode)
      .exec();
    return true;
  }

  async releaseRoomName(hostId: string, roomName: string, roomCode: string): Promise<void> {
    const key = roomNameKey(hostId, roomName);
    const raw = await this.redis.get(key);
    if (!raw || !raw.startsWith(`${roomCode}\n`)) return;
    const ownerId = raw.split("\n")[1] ?? this.defaultOwnerId;
    await this.redis.eval(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('DEL', KEYS[1]); redis.call('DEL', KEYS[2]); redis.call('SREM', KEYS[3], ARGV[2]); redis.call('SREM', KEYS[4], ARGV[2]); return 1 else return 0 end",
      4,
      key,
      roomRegistryKey(roomCode),
      `${ROOT}:rooms`,
      ownerRoomsKey(ownerId),
      raw,
      roomCode,
    );
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}
