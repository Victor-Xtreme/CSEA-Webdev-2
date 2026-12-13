import type { FastifyInstance } from "fastify";
import { exportQuiz, parseQuizFile, validateQuiz } from "@quizroom/schema";
import { requestedHostId, type HostIdentity } from "../plugins/hostIdentity.js";
import type { ServerRepository } from "../../store/repository.js";

async function identifyHost(hostId: string | undefined, auth: HostIdentity) {
  return auth.identify(hostId);
}

export function registerQuizRoutes(
  app: FastifyInstance,
  repository: ServerRepository,
  hostIdentity: HostIdentity,
) {
  app.get("/api/quizzes", async (request, reply) => {
    const hostId = await identifyHost(requestedHostId(request.headers), hostIdentity);
    if (!hostId) return reply.code(400).send({ error: "host_id_required" });
    const rows = await repository.listQuizzes(hostId);
    return rows.map(({ id, title, schemaVersion, createdAt, updatedAt }) => ({
      id, title, schemaVersion, createdAt, updatedAt,
    }));
  });

  app.post<{ Body: unknown }>("/api/quizzes", async (request, reply) => {
    const hostId = await identifyHost(requestedHostId(request.headers), hostIdentity);
    if (!hostId) return reply.code(400).send({ error: "host_id_required" });
    const parsed = validateQuiz(request.body);
    if (!parsed.success)
      return reply.code(400).send({ error: "invalid_quiz", issues: parsed.error.issues });
    const row = await repository.createQuiz(hostId, parsed.data);
    return reply.code(201).send(row);
  });

  app.post<{ Body: { source?: unknown } }>("/api/quizzes/import", async (request, reply) => {
    const hostId = await identifyHost(requestedHostId(request.headers), hostIdentity);
    if (!hostId) return reply.code(400).send({ error: "host_id_required" });
    if (typeof request.body?.source !== "string")
      return reply.code(400).send({ error: "invalid_import", message: "source must be a JSON string" });
    const imported = parseQuizFile(request.body.source);
    if (!imported.ok) return reply.code(400).send({ error: "invalid_quiz", issues: imported.issues });
    const row = await repository.createQuiz(hostId, imported.quiz);
    return reply.code(201).send(row);
  });

  app.get<{ Params: { id: string }; Querystring: { flatten?: boolean } }>("/api/quizzes/:id/export", async (request, reply) => {
    const hostId = await identifyHost(requestedHostId(request.headers), hostIdentity);
    if (!hostId) return reply.code(400).send({ error: "host_id_required" });
    const row = await repository.getQuiz(hostId, request.params.id);
    if (!row) return reply.code(404).send({ error: "not_found" });
    return reply.type("application/json; charset=utf-8").send(exportQuiz(row.definition, { flatten: request.query.flatten }));
  });

  app.get<{ Params: { id: string } }>("/api/quizzes/:id", async (request, reply) => {
    const hostId = await identifyHost(requestedHostId(request.headers), hostIdentity);
    if (!hostId) return reply.code(400).send({ error: "host_id_required" });
    const row = await repository.getQuiz(hostId, request.params.id);
    return row ? row : reply.code(404).send({ error: "not_found" });
  });

  app.put<{ Params: { id: string }; Body: unknown }>("/api/quizzes/:id", async (request, reply) => {
    const hostId = await identifyHost(requestedHostId(request.headers), hostIdentity);
    if (!hostId) return reply.code(400).send({ error: "host_id_required" });
    const parsed = validateQuiz(request.body);
    if (!parsed.success)
      return reply.code(400).send({ error: "invalid_quiz", issues: parsed.error.issues });
    const row = await repository.updateQuiz(hostId, request.params.id, parsed.data);
    return row ? row : reply.code(404).send({ error: "not_found" });
  });

  app.delete<{ Params: { id: string } }>("/api/quizzes/:id", async (request, reply) => {
    const hostId = await identifyHost(requestedHostId(request.headers), hostIdentity);
    if (!hostId) return reply.code(400).send({ error: "host_id_required" });
    const deleted = await repository.deleteQuiz(hostId, request.params.id);
    return deleted ? reply.code(204).send() : reply.code(404).send({ error: "not_found" });
  });
}
