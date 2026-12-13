import type { FastifyInstance } from "fastify";
import { requestedHostId, type HostIdentity } from "../plugins/hostIdentity.js";
import type { ServerRepository } from "../../store/repository.js";

export function registerSessionRoutes(
  app: FastifyInstance,
  repository: ServerRepository,
  hostIdentity: HostIdentity,
) {
  app.get("/api/sessions", async (request, reply) => {
    const hostId = await hostIdentity.identify(requestedHostId(request.headers));
    if (!hostId) return reply.code(400).send({ error: "host_id_required" });
    const sessions = await repository.listSessions(hostId);
    return sessions.map(({ roomCode: _roomKey, ...session }) => {
      void _roomKey;
      return session;
    });
  });

  app.get<{ Params: { id: string } }>("/api/sessions/:id", async (request, reply) => {
    const hostId = await hostIdentity.identify(requestedHostId(request.headers));
    if (!hostId) return reply.code(400).send({ error: "host_id_required" });
    const session = await repository.getSessionHistory(hostId, request.params.id);
    if (!session) return reply.code(404).send({ error: "not_found" });
    const { roomCode: _roomKey, ...publicSession } = session;
    void _roomKey;
    return publicSession;
  });
}
