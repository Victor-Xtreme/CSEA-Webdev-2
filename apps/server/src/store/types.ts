import type { Session } from "@quizroom/schema";

export interface RoomStore {
  get(roomCode: string): Promise<Session | undefined>;
  put(session: Session): Promise<void>;
  delete(roomCode: string): Promise<void>;
  list(): Promise<Session[]>;
}

export class MemoryRoomStore implements RoomStore {
  readonly #sessions = new Map<string, Session>();

  async get(roomCode: string) {
    return this.#sessions.get(roomCode);
  }

  async put(session: Session) {
    this.#sessions.set(session.roomCode, session);
  }

  async delete(roomCode: string) {
    this.#sessions.delete(roomCode);
  }

  async list() {
    return [...this.#sessions.values()];
  }
}
