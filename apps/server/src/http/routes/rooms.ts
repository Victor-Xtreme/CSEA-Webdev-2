import type { FastifyInstance } from "fastify";
import { roomRouteKey, validateQuiz, type Quiz } from "@quizroom/schema";
import { RoomManager } from "../../rooms/RoomManager.js";
import { activePlayers } from "@quizroom/engine";
import type { ServerRepository } from "../../store/repository.js";
import { requestedHostId, type HostIdentity } from "../plugins/hostIdentity.js";

type CreateRoomBody = { quiz?: unknown; quizId?: string; roomName?: string };

export function registerRoomRoutes(
  app: FastifyInstance,
  rooms: RoomManager,
  repository: ServerRepository,
  hostIdentity: HostIdentity,
) {
  app.get<{ Params: { hostId: string; roomName: string } }>("/api/hosts/:hostId/rooms/:roomName", async (request, reply) => {
    const room = rooms.getForHostAndName(request.params.hostId, request.params.roomName);
    if (!room) return reply.code(404).send({ exists: false });
    return {
      exists: true,
      joinable: room.session.phase === "lobby",
      roomName: room.session.roomName,
      playerCount: activePlayers(room.session).length,
    };
  });

  app.post<{ Body: CreateRoomBody | unknown }>("/api/rooms", async (request, reply) => {
    const body = request.body as CreateRoomBody;
    const hostId = await hostIdentity.identify(requestedHostId(request.headers));
    if (!hostId) return reply.code(400).send({ error: "host_id_required" });
    const roomName = body?.roomName?.trim();
    if (!roomName || roomName === "." || roomName === ".." || roomName.length > 64 || roomName.includes("/") || roomName.includes("\\") || /[\p{Cc}]/u.test(roomName)) return reply.code(400).send({ error: "invalid_room_name", message: "roomName must be 1–64 characters and cannot contain slashes or control characters" });
    const routeKey = request.headers["x-room-route"];
    if (routeKey && routeKey !== roomRouteKey(hostId, roomName))
      return reply.code(400).send({ error: "invalid_room_route", message: "Room routing key does not match hostId and roomName" });
    if (rooms.hasActiveName(hostId, roomName)) return reply.code(409).send({ error: "room_name_in_use" });

    let quiz: Quiz;
    let quizId: string | null;
    if (typeof body?.quizId === "string") {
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
      quizId = null;
    }

    let session: import("@quizroom/schema").Session;
    try {
      session = await rooms.create(quiz, hostId, roomName);
    } catch (error) {
      if (error instanceof Error && error.message.includes("already active")) return reply.code(409).send({ error: "room_name_in_use" });
      throw error;
    }
    try {
      if (quizId === null) {
        const saved = await repository.createQuiz(hostId, quiz);
        quizId = saved.id;
      }
      await repository.createSession({
        id: session.id,
        quizId,
        hostId,
        roomCode: session.roomCode,
        roomName: session.roomName,
        quizSnapshot: session.quiz,
        status: session.phase,
        startedAt: session.startedAt === null ? null : new Date(session.startedAt),
        endedAt: session.finishedAt === null ? null : new Date(session.finishedAt),
        createdAt: new Date(session.createdAt),
      });
    } catch (error) {
      await rooms.remove(session.roomCode);
      throw error;
    }
    return reply.code(201).send({
      hostId: session.hostId,
      roomName: session.roomName,
      sessionId: session.id,
    });
  });
}
