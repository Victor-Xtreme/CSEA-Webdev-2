import { createHash, randomBytes } from "node:crypto";

const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export class ResumeTokens {
  readonly #players = new Map<string, { roomCode: string; playerId: string }>();

  issue(roomCode: string, playerId: string): string {
    const token = randomBytes(32).toString("base64url");
    this.#players.set(digest(token), { roomCode, playerId });
    return token;
  }

  resolve(token: string) {
    return this.#players.get(digest(token));
  }
}
