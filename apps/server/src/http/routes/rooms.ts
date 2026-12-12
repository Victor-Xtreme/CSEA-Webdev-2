import type { FastifyInstance } from "fastify";
import { validateQuiz, type Quiz } from "@quizroom/schema";
import { RoomManager } from "../../rooms/RoomManager.js";
import { activePlayers } from "@quizroom/engine";
import type { ServerRepository } from "../../store/repository.js";
import { bearerToken, type HostAuth } from "../plugins/hostAuth.js";

type CreateRoomBody = { quiz?: unknown; quizId?: string };

export function registerRoomRoutes(
  app: FastifyInstance,
  rooms: RoomManager,
  repository: ServerRepository,
  hostAuth: HostAuth,
) {
  app.get<{ Params: { code: string } }>("/api/rooms/:code", async (request, reply) => {
    const room = rooms.get(request.params.code);
    if (!room) return reply.code(404).send({ exists: false });
    return {
      exists: true,
      joinable: room.session.phase === "lobby",
      roomCode: room.session.roomCode,
      playerCount: activePlayers(room.session).length,
    };
  });

  app.post<{ Body: CreateRoomBody | unknown }>("/api/rooms", async (request, reply) => {
    const body = request.body as CreateRoomBody;
    const token = bearerToken(request.headers.authorization);
    let hostId = token ? await hostAuth.resolve(token) : undefined;
    let issuedHostToken: string | undefined;
    if (token && !hostId) return reply.code(401).send({ error: "unauthorized" });

    let quiz: Quiz;
    let quizId: string | null;
    if (typeof body?.quizId === "string") {
      if (!hostId) return reply.code(401).send({ error: "unauthorized" });
      const saved = await repository.getQuiz(hostId, body.quizId);
      if (!saved) return reply.code(404).send({ error: "quiz_not_found" });
      quiz = saved.definition;
      quizId = saved.id;
    } else {
      const candidate = body && Object.hasOwn(body, "quiz") ? body.quiz : request.body;
      const parsed = validateQuiz(candidate);
      if (!parsed.success)
        return reply.code(400).send({ error: "invalid_quiz", issues: parsed.error.issues });
      quiz = parsed.data;
      if (!hostId) {
        const created = await hostAuth.create();
        hostId = created.hostId;
        issuedHostToken = created.token;
      }
      const saved = await repository.createQuiz(hostId, quiz);
      quizId = saved.id;
    }

    const session = await rooms.create(quiz, hostId!);
    await repository.createSession({
      id: session.id,
      quizId,
      hostId: hostId!,
      roomCode: session.roomCode,
      quizSnapshot: session.quiz,
      status: session.phase,
      startedAt: session.startedAt === null ? null : new Date(session.startedAt),
      endedAt: session.finishedAt === null ? null : new Date(session.finishedAt),
      createdAt: new Date(session.createdAt),
    });
    return reply.code(201).send({
      roomCode: session.roomCode,
      sessionId: session.id,
      ...(issuedHostToken ? { hostToken: issuedHostToken } : {}),
    });
  });
}
