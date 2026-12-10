import { createHash, randomBytes, randomUUID } from "node:crypto";

const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export class HostAuth {
  readonly #tokens = new Map<string, string>();

  create(): { hostId: string; token: string } {
    const hostId = randomUUID();
    const token = randomBytes(32).toString("base64url");
    this.#tokens.set(digest(token), hostId);
    return { hostId, token };
  }

  resolve(token: string): string | undefined {
    return this.#tokens.get(digest(token));
  }
}
