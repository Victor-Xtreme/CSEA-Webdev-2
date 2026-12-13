import { randomUUID } from "node:crypto";
import { resolveQuiz, type Quiz, type Session } from "@quizroom/schema";
import type { EffectHandler } from "./Room.js";
import { Room } from "./Room.js";
import { generateRoomCode } from "./roomCode.js";
import type { RoomStore } from "../store/types.js";

export interface RoomManagerOptions {
  onRemove?: (roomCode: string) => void | Promise<void>;
  isRoomCodeReserved?: (roomCode: string) => Promise<boolean>;
  endedRoomRetentionMs?: number;
  maxEndedRooms?: number;
  cleanupIntervalMs?: number;
}

const DEFAULT_ENDED_ROOM_RETENTION_MS = 5 * 60 * 1000;
const DEFAULT_MAX_ENDED_ROOMS = 100;
const DEFAULT_CLEANUP_INTERVAL_MS = 30 * 1000;

export class RoomManager {
  readonly #rooms = new Map<string, Room>();
  readonly #hosts = new Map<string, string>();
  readonly #cleanupTimer: ReturnType<typeof setInterval>;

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
  }

  async create(quiz: Quiz, hostId: string): Promise<Session> {
    let roomCode = generateRoomCode(this.random);
    while (this.#rooms.has(roomCode) || (await this.store.get(roomCode)) || (await this.options.isRoomCodeReserved?.(roomCode)))
      roomCode = generateRoomCode(this.random);
    const session: Session = {
      id: randomUUID(),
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
    this.#rooms.set(roomCode, room);
    this.#hosts.set(roomCode, hostId);
    await this.store.put(session);
    return session;
  }

  get(roomCode: string): Room | undefined {
    return this.#rooms.get(roomCode.toUpperCase());
  }

  hostFor(roomCode: string): string | undefined {
    return this.#hosts.get(roomCode.toUpperCase());
  }

  async remove(roomCode: string): Promise<void> {
    const code = roomCode.toUpperCase();
    const room = this.#rooms.get(code);
    if (room) await room.close();
    this.#rooms.delete(code);
    this.#hosts.delete(code);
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
