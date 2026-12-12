import type { FastifyInstance } from "fastify";
import { activePlayers } from "@quizroom/engine";
import type { Server } from "socket.io";
import type { RoomManager } from "../../rooms/RoomManager.js";
import type { ServerRepository } from "../../store/repository.js";

export function registerAdminRoutes(
  app: FastifyInstance,
  rooms: RoomManager,
  repository: ServerRepository,
  io: Server,
) {
  app.get("/api/admin/overview", async () => {
    const summary = await repository.getAdminSummary();
    const activeRooms = rooms.list().map((session) => {
      const round = session.quiz.rounds[session.currentRoundIndex];
      const question = round?.questions[session.currentQuestionIndex];
      const players = activePlayers(session);
      return {
        sessionId: session.id,
        roomCode: session.roomCode,
        quizTitle: session.quiz.title,
        phase: session.phase,
        createdAt: session.createdAt,
        startedAt: session.startedAt,
        playerCount: players.length,
        connectedPlayerCount: players.filter((player) => player.connected).length,
        roundTitle: round?.title ?? null,
        questionPrompt: question?.prompt.text ?? null,
        questionIndex: question ? session.currentQuestionIndex + 1 : null,
        questionCount: round?.questions.length ?? null,
      };
    });

    const quizRooms = new Map<string, number>();
    for (const room of activeRooms) {
      if (room.phase !== "ended")
        quizRooms.set(room.quizTitle, (quizRooms.get(room.quizTitle) ?? 0) + 1);
    }
    const liveRooms = activeRooms.filter((room) => room.phase !== "ended");

    return {
      generatedAt: new Date().toISOString(),
      counts: {
        hosts: summary.hostCount,
        savedQuizzes: summary.quizCount,
        sessions: summary.sessionCount,
        roomProcesses: activeRooms.length,
        playingRooms: liveRooms.filter((room) => room.phase === "running").length,
        players: liveRooms.reduce((total, room) => total + room.playerCount, 0),
        connectedPlayers: liveRooms.reduce((total, room) => total + room.connectedPlayerCount, 0),
        sockets: io.engine.clientsCount,
      },
      activeQuizzes: [...quizRooms].map(([title, activeRoomCount]) => ({ title, activeRoomCount })),
      activeRooms,
      recentSessions: summary.recentSessions.map((session) => {
        const inMemory = activeRooms.some((room) => room.sessionId === session.id);
        return {
          ...session,
          displayStatus: !inMemory && session.status !== "ended" ? "interrupted" : session.status,
        };
      }),
    };
  });
}
