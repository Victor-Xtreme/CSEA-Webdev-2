import type { ServerRepository } from "../../store/repository.js";

export class HostIdentity {
  constructor(private readonly repository: Pick<ServerRepository, "createHost" | "findHostById">) {}

  async identify(hostId: string | undefined): Promise<string | undefined> {
    const id = hostId?.trim();
    if (!id || id === "." || id === ".." || id.length > 100 || !/^[A-Za-z0-9._-]+$/.test(id)) return undefined;
    await this.repository.createHost(id);
    return id;
  }

  async lookup(hostId: string | undefined): Promise<string | undefined> {
    const id = hostId?.trim();
    if (!id || id === "." || id === ".." || id.length > 100 || !/^[A-Za-z0-9._-]+$/.test(id)) return undefined;
    return this.repository.findHostById(id);
  }
}

export function requestedHostId(headers: Record<string, string | string[] | undefined>): string | undefined {
  const value = headers["x-host-id"];
  return typeof value === "string" ? value : undefined;
}
