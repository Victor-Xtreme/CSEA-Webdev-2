import { randomUUID } from "node:crypto";
import { resolveQuiz, type Quiz, type Session } from "@quizroom/schema";
import type { EffectHandler } from "./Room.js";
import { Room } from "./Room.js";
import { generateRoomCode } from "./roomCode.js";
import type { RoomStore } from "../store/types.js";

export class RoomManager {
  readonly #rooms = new Map<string, Room>();
  readonly #hosts = new Map<string, string>();

  constructor(
    private readonly store: RoomStore,
    private readonly runEffects: EffectHandler,
    private readonly now: () => number = Date.now,
    private readonly random: () => number = Math.random,
  ) {}

  async create(quiz: Quiz, hostId: string): Promise<Session> {
    let roomCode = generateRoomCode(this.random);
    while (this.#rooms.has(roomCode) || (await this.store.get(roomCode)))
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
  }

  list(): Session[] {
    return [...this.#rooms.values()].map((room) => room.session);
  }
}
