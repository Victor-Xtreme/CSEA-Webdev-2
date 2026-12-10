import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { ServerRepository } from "../../store/repository.js";

const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export class HostAuth {
  constructor(private readonly repository: Pick<ServerRepository, "createHost" | "findHostByTokenHash">) {}

  async create(): Promise<{ hostId: string; token: string }> {
    const hostId = randomUUID();
    const token = randomBytes(32).toString("base64url");
    await this.repository.createHost(hostId, digest(token));
    return { hostId, token };
  }

  resolve(token: string): Promise<string | undefined> {
    return this.repository.findHostByTokenHash(digest(token));
  }
}

export function bearerToken(authorization: string | undefined): string | undefined {
  if (!authorization) return undefined;
  const match = /^Bearer\s+([A-Za-z0-9_-]{32,})$/i.exec(authorization);
  return match?.[1];
}
