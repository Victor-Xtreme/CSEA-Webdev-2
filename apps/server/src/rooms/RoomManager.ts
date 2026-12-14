import { randomUUID } from "node:crypto";
import { resolveQuiz, SessionSnapshotSchema, type Quiz, type Session } from "@quizroom/schema";
import type { EffectHandler } from "./Room.js";
import { Room } from "./Room.js";
import type { RoomStore } from "../store/types.js";

export interface RoomManagerOptions {
  onRemove?: (roomCode: string) => void | Promise<void>;
  endedRoomRetentionMs?: number;
  maxEndedRooms?: number;
  cleanupIntervalMs?: number;
  ownerId?: string;
}

const DEFAULT_ENDED_ROOM_RETENTION_MS = 5 * 60 * 1000;
const DEFAULT_MAX_ENDED_ROOMS = 100;
const DEFAULT_CLEANUP_INTERVAL_MS = 30 * 1000;

export class RoomManager {
  readonly #rooms = new Map<string, Room>();
  readonly #hosts = new Map<string, string>();
  readonly #roomNames = new Map<string, string>();
  readonly #cleanupTimer: ReturnType<typeof setInterval>;
  readonly #ready: Promise<void>;

  constructor(
    private readonly store: RoomStore,
    private readonly runEffects: EffectHandler,
    private readonly now: () => number = Date.now,
    private readonly random: () => number = Math.random,
    private readonly options: RoomManagerOptions = {},
  ) {
    this.#cleanupTimer = setInterval(
      () => void this.cleanupEndedRooms(),
      options.cleanupIntervalMs ?? DEFAULT_CLEANUP_INTERVAL_MS,
    );
    this.#cleanupTimer.unref?.();
    this.#ready = this.restoreRooms();
  }

  ready(): Promise<void> {
    return this.#ready;
  }

  private async restoreRooms() {
    for (const snapshot of await this.store.list(this.options.ownerId)) {
      const parsed = SessionSnapshotSchema.safeParse(snapshot);
      if (!parsed.success) {
        await this.store.delete(snapshot.roomCode);
        continue;
      }
      const session = parsed.data as Session;
      const nameKey = this.roomNameKey(session.hostId, session.roomName);
      if (this.#roomNames.has(nameKey)) {
        await this.store.delete(session.roomCode);
        continue;
      }
      let disconnected = false;
      for (const player of Object.values(session.players)) {
        if (player.connected) {
          player.connected = false;
          disconnected = true;
        }
      }
      if (disconnected) {
        session.revision += 1;
        await this.store.put(session);
      }
      const room = new Room(session, this.runEffects, this.now, this.random);
      this.#rooms.set(session.roomCode, room);
      this.#hosts.set(session.roomCode, session.hostId);
      this.#roomNames.set(nameKey, session.roomCode);
      if (session.phase === "running")
        await room.dispatch({ type: "game.pause", reason: "hostDisconnected" });
      else
        await room.dispatch({ type: "runtime.restore" });
    }
  }

  async create(quiz: Quiz, hostId: string, roomName: string): Promise<Session> {
    await this.ready();
    const normalizedName = roomName.trim();
    if (!hostId || hostId === "." || hostId === ".." || hostId.length > 100 || !/^[A-Za-z0-9._-]+$/.test(hostId)) throw new Error("Invalid host ID");
    if (!normalizedName || normalizedName === "." || normalizedName === ".." || normalizedName.length > 64 || normalizedName.includes("/") || normalizedName.includes("\\") || /[\p{Cc}]/u.test(normalizedName)) throw new Error("Room name must be 1–64 characters and cannot contain slashes or control characters");
    const nameKey = this.roomNameKey(hostId, normalizedName);
    if (this.#roomNames.has(nameKey)) throw new Error("That room name is already active for this host");
    const roomCode = randomUUID();
    const session: Session = {
      id: randomUUID(),
      hostId,
      roomName: normalizedName,
      roomCode,
      phase: "lobby",
      quiz: resolveQuiz(quiz),
      players: {},
      currentRoundIndex: -1,
      currentQuestionIndex: -1,
      questionRun: null,
      ledger: [],
      createdAt: this.now(),
      startedAt: null,
      finishedAt: null,
      revision: 0,
      tieBreakEligiblePlayerIds: null,
      kickedPlayerIds: [],
    };
    const room = new Room(session, this.runEffects, this.now, this.random);
    let registered = false;
    let claimed = false;
    try {
      if (this.store.registerRoom) {
        registered = await this.store.registerRoom(session, this.options.ownerId ?? "local");
        if (!registered) throw new Error("That room name is already active for this host");
      } else {
        const claimResult = await this.store.claimRoomName?.(hostId, normalizedName, roomCode, this.options.ownerId ?? "local");
        if (claimResult === false) throw new Error("That room name is already active for this host");
        claimed = claimResult === true;
        await this.store.put(session);
      }
    } catch (error) {
      if (registered) await this.store.delete(roomCode);
      else if (claimed) await this.store.releaseRoomName?.(hostId, normalizedName, roomCode);
      throw error;
    }
    this.#rooms.set(roomCode, room);
    this.#hosts.set(roomCode, hostId);
    this.#roomNames.set(nameKey, roomCode);
    return session;
  }

  get(roomCode: string): Room | undefined {
    return this.#rooms.get(roomCode);
  }

  hostFor(roomCode: string): string | undefined {
    return this.#hosts.get(roomCode);
  }

  getForHostAndName(hostId: string, roomName: string): Room | undefined {
    const code = this.#roomNames.get(this.roomNameKey(hostId, roomName));
    return code ? this.#rooms.get(code) : undefined;
  }

  hasActiveName(hostId: string, roomName: string) {
    return this.#roomNames.has(this.roomNameKey(hostId, roomName));
  }

  private roomNameKey(hostId: string, roomName: string) {
    return `${hostId}\u0000${roomName.trim().toLowerCase()}`;
  }

  async remove(roomCode: string): Promise<void> {
    const code = roomCode;
    const room = this.#rooms.get(code);
    if (room) await room.close();
    this.#rooms.delete(code);
    const hostId = this.#hosts.get(code);
    const roomName = room?.session.roomName;
    this.#hosts.delete(code);
    if (hostId && roomName) this.#roomNames.delete(this.roomNameKey(hostId, roomName));
    await this.store.delete(code);
    await this.options.onRemove?.(code);
  }

  async cleanupEndedRooms(): Promise<void> {
    const now = this.now();
    const retentionMs = this.options.endedRoomRetentionMs ?? DEFAULT_ENDED_ROOM_RETENTION_MS;
    const maxEndedRooms = this.options.maxEndedRooms ?? DEFAULT_MAX_ENDED_ROOMS;
    const ended = [...this.#rooms.entries()]
      .filter(([, room]) => room.session.phase === "ended")
      .sort(([, left], [, right]) => (left.session.finishedAt ?? left.session.createdAt) - (right.session.finishedAt ?? right.session.createdAt));
    const expired = ended.filter(([, room]) => now - (room.session.finishedAt ?? room.session.createdAt) >= retentionMs);
    const retained = ended.filter(([, room]) => now - (room.session.finishedAt ?? room.session.createdAt) < retentionMs);
    const overCapacity = retained.slice(0, Math.max(0, retained.length - maxEndedRooms));
    const removeCodes = new Set([...expired, ...overCapacity].map(([code]) => code));

    for (const code of removeCodes) await this.remove(code);
  }

  close(): void {
    clearInterval(this.#cleanupTimer);
  }

  list(): Session[] {
    return [...this.#rooms.values()].map((room) => room.session);
  }
}
