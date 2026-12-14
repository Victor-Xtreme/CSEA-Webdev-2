import type { Session } from "@quizroom/schema";

export interface RoomStore {
  get(roomCode: string): Promise<Session | undefined>;
  put(session: Session): Promise<void>;
  delete(roomCode: string): Promise<void>;
  list(ownerId?: string): Promise<Session[]>;
  claimRoomName?(hostId: string, roomName: string, roomCode: string, ownerId: string): Promise<boolean>;
  registerRoom?(session: Session, ownerId: string): Promise<boolean>;
  releaseRoomName?(hostId: string, roomName: string, roomCode: string): Promise<void>;
  close?(): Promise<void>;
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

  async list(_ownerId?: string) {
    void _ownerId;
    return [...this.#sessions.values()];
  }

  async claimRoomName(hostId: string, roomName: string, roomCode: string) {
    const key = `${hostId}\u0000${roomName.trim().toLocaleLowerCase()}`;
    if ([...this.#sessions.values()].some((session) => `${session.hostId}\u0000${session.roomName.trim().toLocaleLowerCase()}` === key && session.roomCode !== roomCode)) return false;
    return true;
  }

  async registerRoom(session: Session) {
    if ([...this.#sessions.values()].some((existing) => existing.hostId === session.hostId && existing.roomName.trim().toLowerCase() === session.roomName.trim().toLowerCase())) return false;
    this.#sessions.set(session.roomCode, session);
    return true;
  }

  async releaseRoomName() {}

  async close() {}
}
