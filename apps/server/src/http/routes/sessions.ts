import type { FastifyInstance } from "fastify";
import { bearerToken, type HostAuth } from "../plugins/hostAuth.js";
import type { ServerRepository } from "../../store/repository.js";

export function registerSessionRoutes(
  app: FastifyInstance,
  repository: ServerRepository,
  hostAuth: HostAuth,
) {
  app.get("/api/sessions", async (request, reply) => {
    const token = bearerToken(request.headers.authorization);
    const hostId = token ? await hostAuth.resolve(token) : undefined;
    if (!hostId) return reply.code(401).send({ error: "unauthorized" });
    return repository.listSessions(hostId);
  });

  app.get<{ Params: { id: string } }>("/api/sessions/:id", async (request, reply) => {
    const token = bearerToken(request.headers.authorization);
    const hostId = token ? await hostAuth.resolve(token) : undefined;
    if (!hostId) return reply.code(401).send({ error: "unauthorized" });
    const session = await repository.getSessionHistory(hostId, request.params.id);
    return session ? session : reply.code(404).send({ error: "not_found" });
  });
}
