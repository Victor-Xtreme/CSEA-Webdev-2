import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { activePlayers, projectHost, projectPublic } from "@quizroom/engine";
import {
  ClientMessageSchema,
  ServerMessageSchema,
  type ClientMessage,
  type ErrorCode,
  type ServerMessage,
} from "@quizroom/schema";
import { createEffectRunner } from "./effects/runEffects.js";
import { HostIdentity } from "./http/plugins/hostIdentity.js";
import { registerQuizRoutes } from "./http/routes/quizzes.js";
import { registerRoomRoutes } from "./http/routes/rooms.js";
import { registerSessionRoutes } from "./http/routes/sessions.js";
import { registerAdminRoutes } from "./http/routes/admin.js";
import { healthResponse } from "./http/routes/health.js";
import { config } from "./config.js";
import { logger } from "./observability/logger.js";
import { RateLimiter } from "./realtime/rateLimit.js";
import {
  dispatchClientMessage,
  type ConnectionIdentity,
  type DispatchResult,
} from "./realtime/gateway.js";
import { joinPlayer } from "./realtime/handlers/join.js";
import {
  hostChannel,
  playerChannel,
  publicChannel,
} from "./realtime/channels.js";
import { makePong } from "./realtime/timeSync.js";
import { ResumeTokens } from "./realtime/resumeTokens.js";
import { SocketHub } from "./realtime/socketHub.js";
import { RoomManager } from "./rooms/RoomManager.js";
import { SystemScheduler } from "./rooms/scheduler.js";
import { MemoryRoomStore } from "./store/types.js";
import { MemoryServerRepository, type ServerRepository } from "./store/repository.js";
import { openDatabase } from "./db/client.js";
import { PostgresRepository } from "./store/postgresRepository.js";

type Ack = (result: unknown) => void;
type SocketDispatchResult =
  | { ok: true; serverMessage?: ServerMessage }
  | { ok: false; code: ErrorCode; message: string }
  | Extract<DispatchResult, { handled: false }>;
type SocketState = {
  roomCode: string;
  identity: ConnectionIdentity;
  playerId?: string;
};

function expectedRevision(message: ClientMessage): number | undefined {
  switch (message.type) {
    case "host.command":
    case "host.judgeAnswer":
    case "host.voidQuestion":
    case "host.chooseNextTurn":
    case "host.adjustScore":
    case "host.revealHint":
    case "host.resolveTiebreak":
      return message.data.expectedRevision;
    default:
      return undefined;
  }
}

function serverMessage(message: ServerMessage): ServerMessage {
  return ServerMessageSchema.parse(message);
}

function send(socket: Socket, message: ServerMessage) {
  socket.emit("server.message", serverMessage(message));
}

function errorMessage(code: ErrorCode, message: string): ServerMessage {
  return serverMessage({
    type: "protocol.error",
    data: { code, message },
  });
}

export interface QuizroomServer {
  app: FastifyInstance;
  io: SocketIOServer;
  rooms: RoomManager;
  close(): Promise<void>;
}

export function createApplication(options: { repository?: ServerRepository; hostDisconnectGraceMs?: number } = {}): QuizroomServer {
  const repository = options.repository ?? new MemoryServerRepository();
  const app = Fastify({ logger: false, bodyLimit: 1_000_000 });
  const io = new SocketIOServer(app.server, {
    maxHttpBufferSize: 64 * 1024,
    cors: { origin: false },
  });
  const scheduler = new SystemScheduler();
  const store = new MemoryRoomStore();
  const hub = new SocketHub(io);
  const hostSockets = new Map<string, Set<string>>();
  const hostDisconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const autoPausedRooms = new Set<string>();
  const hostIdentity = new HostIdentity(repository);
  const resumeTokens = new ResumeTokens();
  const limiter = new RateLimiter(
    config.rateLimitMax,
    config.rateLimitWindowMs,
  );
  const runEffects = createEffectRunner({
    store,
    scheduler,
    hub,
    repository,
    log: (level, message, context) => logger[level](message, context),
  });
  const rooms = new RoomManager(store, runEffects, Date.now, Math.random, {
    onRemove: (roomCode) => {
      const timer = hostDisconnectTimers.get(roomCode);
      if (timer) clearTimeout(timer);
      hostDisconnectTimers.delete(roomCode);
      hostSockets.delete(roomCode);
      autoPausedRooms.delete(roomCode);
      io.to(publicChannel(roomCode)).to(hostChannel(roomCode)).disconnectSockets(true);
    },
  });
  const playerSockets = new Map<string, Set<string>>();

  function trackHostSocket(roomCode: string, socketId: string) {
    const timer = hostDisconnectTimers.get(roomCode);
    if (timer) clearTimeout(timer);
    hostDisconnectTimers.delete(roomCode);
    const sockets = hostSockets.get(roomCode) ?? new Set<string>();
    sockets.add(socketId);
    hostSockets.set(roomCode, sockets);
  }

  function untrackHostSocket(roomCode: string, socketId: string) {
    const sockets = hostSockets.get(roomCode);
    sockets?.delete(socketId);
    if (sockets?.size) return;
    hostSockets.delete(roomCode);
    const room = rooms.get(roomCode);
    if (!room || room.session.phase !== "running") return;
    const timer = setTimeout(() => {
      hostDisconnectTimers.delete(roomCode);
      if (hostSockets.get(roomCode)?.size || room.session.phase !== "running") return;
      void room.dispatch({ type: "game.pause" }).then(async () => {
        if (room.session.phase !== "paused") return;
        if (hostSockets.get(roomCode)?.size) await room.dispatch({ type: "game.resume" });
        else autoPausedRooms.add(roomCode);
      }).catch((error: unknown) => logger.error("host disconnect pause failed", {
        roomCode,
        error: error instanceof Error ? error.message : String(error),
      }));
    }, options.hostDisconnectGraceMs ?? config.hostDisconnectGraceMs);
    timer.unref?.();
    hostDisconnectTimers.set(roomCode, timer);
  }

  async function reclaimHost(roomCode: string, socketId: string) {
    if (!autoPausedRooms.delete(roomCode)) return;
    if (!hostSockets.get(roomCode)?.has(socketId)) return;
    const room = rooms.get(roomCode);
    if (room?.session.phase === "paused") await room.dispatch({ type: "game.resume" });
  }

  app.get("/healthz", async () => healthResponse());
  app.get("/metrics", async () => ({
    ...metrics.snapshot(rooms.list().length, io.engine.clientsCount),
  }));
  app.post<{ Body: { hostId?: unknown } }>("/api/hosts", async (request, reply) => {
    const hostId = await hostIdentity.identify(typeof request.body?.hostId === "string" ? request.body.hostId : undefined);
    if (!hostId) return reply.code(400).send({ error: "invalid_host_id", message: "hostId must use 1–100 letters, numbers, dots, underscores, or hyphens and cannot be . or .." });
    return reply.code(200).send({ hostId });
  });
  registerQuizRoutes(app, repository, hostIdentity);
  registerRoomRoutes(app, rooms, repository, hostIdentity);
  registerSessionRoutes(app, repository, hostIdentity);
  registerAdminRoutes(app, rooms, repository, io);

  const metrics = {
    snapshot: (roomCount: number, socketCount: number) => ({
      activeRooms: roomCount,
      connectedSockets: socketCount,
    }),
  };

  io.on("connection", async (socket) => {
    let state: SocketState | undefined;
    const auth = socket.handshake.auth as Record<string, unknown>;
    const hostRoomName = typeof auth.roomName === "string" ? auth.roomName : "";
    const hostIdValue = typeof auth.hostId === "string" ? auth.hostId : "";

    if (hostRoomName && hostIdValue) {
      const room = rooms.getForHostAndName(hostIdValue, hostRoomName);
      const hostId = await hostIdentity.lookup(hostIdValue);
      if (!room || !hostId || rooms.hostFor(room.session.roomCode) !== hostId) {
        socket.disconnect(true);
        return;
      }
      state = { roomCode: room.session.roomCode, identity: { role: "host" } };
      trackHostSocket(room.session.roomCode, socket.id);
      void (async () => {
        await socket.join(hostChannel(room.session.roomCode));
        await reclaimHost(room.session.roomCode, socket.id);
        const currentRoom = rooms.get(room.session.roomCode);
        if (!currentRoom || !socket.connected) return;
        send(socket, {
          type: "room.joined",
          data: { role: "host", revision: currentRoom.session.revision },
        });
        send(socket, {
          type: "view.public",
          data: {
            revision: currentRoom.session.revision,
            view: projectPublic(currentRoom.session),
          },
        });
        send(socket, {
          type: "view.host",
          data: {
            revision: currentRoom.session.revision,
            view: projectHost(currentRoom.session),
          },
        });
      })().catch((error: unknown) => {
        untrackHostSocket(room.session.roomCode, socket.id);
        logger.error("host connection setup failed", {
          socketId: socket.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }

    socket.on("time.sync", () => socket.emit("server.message", makePong()));
    socket.on("client.message", (raw: unknown, acknowledge?: Ack) => {
      void handleClientMessage(socket, raw, state, (next) => {
        state = next;
      })
        .then((result) => {
          acknowledge?.(result);
          if (result.ok && result.serverMessage)
            send(socket, result.serverMessage);
          if (!result.ok && "code" in result)
            send(socket, errorMessage(result.code, result.message));
        })
        .catch((error: unknown) => {
          logger.error("client message failed", {
            socketId: socket.id,
            error: error instanceof Error ? error.message : String(error),
          });
          const failure = {
            ok: false,
            code: "INTERNAL",
            message: "Internal error",
          };
          acknowledge?.(failure);
          send(socket, errorMessage("INTERNAL", "Internal error"));
        });
    });

    socket.on("disconnect", () => {
      limiter.forget(socket.id);
      if (state?.identity.role === "host") untrackHostSocket(state.roomCode, socket.id);
      if (!state?.playerId) return;
      const key = `${state.roomCode}:${state.playerId}`;
      const sockets = playerSockets.get(key);
      sockets?.delete(socket.id);
      if (sockets?.size) return;
      playerSockets.delete(key);
      void rooms
        .get(state.roomCode)
        ?.dispatch({ type: "player.disconnect", playerId: state.playerId });
    });
  });

  async function handleClientMessage(
    socket: Socket,
    raw: unknown,
    currentState: SocketState | undefined,
    setState: (next: SocketState) => void,
  ): Promise<SocketDispatchResult> {
    if (!limiter.allow(socket.id))
      return {
        ok: false as const,
        code: "RATE_LIMITED" as const,
        message: "Too many messages",
      };
    const parsed = ClientMessageSchema.safeParse(raw);
    if (!parsed.success)
      return {
        ok: false as const,
        code: "BAD_REQUEST" as const,
        message: "Invalid client message",
      };
    const message = parsed.data;

    if (message.type === "room.join") {
      if (currentState)
        return {
          ok: false as const,
          code: "CONFLICT" as const,
          message: "Already joined a room",
        };
      const room = rooms.getForHostAndName(message.data.hostId, message.data.roomName);
      if (!room)
        return {
          ok: false as const,
          code: "NOT_FOUND" as const,
          message: "Room not found",
        };
      const roomCode = room.session.roomCode;
      if (message.data.role === "player") {
        if (message.data.resumeToken)
          return resumePlayer(
            socket,
            message.data.resumeToken,
            roomCode,
            setState,
          );
        if (room.session.phase !== "lobby")
          return {
            ok: false as const,
            code: "ROOM_CLOSED" as const,
            message: "This room is no longer accepting new players",
          };
        const playerId = randomUUID();
        const displayName = message.data.displayName.trim();
        if (
          Object.values(room.session.players).some(
            (player) =>
              player.displayName.toLocaleLowerCase() ===
              displayName.toLocaleLowerCase(),
          )
        )
          return {
            ok: false as const,
            code: "CONFLICT" as const,
            message: "Name already taken",
          };
        if (activePlayers(room.session).length >= config.maxPlayers)
          return {
            ok: false as const,
            code: "ROOM_FULL" as const,
            message: "Room is full",
          };
        await socket.join(publicChannel(roomCode));
        const resumeToken = resumeTokens.issue(roomCode, playerId);
        await socket.join(playerChannel(playerId));
        await joinPlayer(room, playerId, displayName);
        setState({
          roomCode,
          identity: { role: "player", playerId },
          playerId,
        });
        trackPlayerSocket(roomCode, playerId, socket.id);
        return {
          ok: true as const,
          serverMessage: serverMessage({
            type: "room.joined",
            data: {
              role: "player",
              playerId,
              resumeToken,
              revision: room.session.revision,
            },
          }),
        };
      }
      await socket.join(publicChannel(roomCode));
      setState({ roomCode, identity: { role: message.data.role } });
      send(socket, {
        type: "room.joined",
        data: { role: message.data.role, revision: room.session.revision },
      });
      send(socket, {
        type: "view.public",
        data: {
          revision: room.session.revision,
          view: projectPublic(room.session),
        },
      });
      return { ok: true as const };
    }

    if (message.type === "room.resume") {
      if (currentState)
        return {
          ok: false as const,
          code: "CONFLICT" as const,
          message: "Already joined a room",
        };
      return resumePlayer(
        socket,
        message.data.resumeToken,
        undefined,
        setState,
      );
    }

    if (!currentState)
      return {
        ok: false as const,
        code: "UNAUTHORIZED" as const,
        message: "Join or authenticate before sending commands",
      };
    if (message.type === "host.createRoom")
      return {
        ok: false as const,
        code: "FORBIDDEN" as const,
        message: "Create rooms with POST /api/rooms",
      };
    const room = rooms.get(currentState.roomCode);
    if (!room)
      return {
        ok: false as const,
        code: "ROOM_CLOSED" as const,
        message: "Room is no longer available",
      };
    const kickTargetIsInRoom = message.type === "host.kickPlayer" &&
      Object.hasOwn(room.session.players, message.data.playerId);
    return dispatchClientMessage(
      room,
      message,
      currentState.identity,
      expectedRevision(message),
    ).then((result) => {
      if (
        result.ok &&
        kickTargetIsInRoom &&
        message.type === "host.kickPlayer" &&
        room.session.kickedPlayerIds?.includes(message.data.playerId)
      ) {
        io.to(playerChannel(message.data.playerId)).emit("server.message", serverMessage({
          type: "room.closed",
          data: { reason: "The host removed you from this room." },
        }));
        io.in(playerChannel(message.data.playerId)).disconnectSockets(true);
      }
      return result;
    });
  }

  async function resumePlayer(
    socket: Socket,
    token: string,
    expectedRoomCode: string | undefined,
    setState: (next: SocketState) => void,
  ) {
    const rebound = resumeTokens.resolve(token);
    const room = rebound && rooms.get(rebound.roomCode);
    if (
      !rebound ||
      (expectedRoomCode && rebound.roomCode !== expectedRoomCode) ||
      !room ||
      !room.session.players[rebound.playerId] ||
      room.session.kickedPlayerIds?.includes(rebound.playerId)
    )
      return {
        ok: false as const,
        code: "UNAUTHORIZED" as const,
        message: "Resume token is invalid",
      };
    const { roomCode, playerId } = rebound;
    await socket.join([publicChannel(roomCode), playerChannel(playerId)]);
    await room.dispatch({ type: "player.reconnect", playerId });
    setState({ roomCode, identity: { role: "player", playerId }, playerId });
    trackPlayerSocket(roomCode, playerId, socket.id);
    return {
      ok: true as const,
      serverMessage: serverMessage({
        type: "room.joined",
        data: {
          role: "player",
          playerId,
          resumeToken: token,
          revision: room.session.revision,
        },
      }),
    };
  }

  function trackPlayerSocket(
    roomCode: string,
    playerId: string,
    socketId: string,
  ) {
    const key = `${roomCode}:${playerId}`;
    const sockets = playerSockets.get(key) ?? new Set<string>();
    sockets.add(socketId);
    playerSockets.set(key, sockets);
  }

  return {
    app,
    io,
    rooms,
    async close() {
      rooms.close();
      scheduler.close();
      await io.close();
      for (const timer of hostDisconnectTimers.values()) clearTimeout(timer);
      hostDisconnectTimers.clear();
      hostSockets.clear();
      autoPausedRooms.clear();
      await app.close();
      await repository.close();
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const database = openDatabase(config.databaseUrl);
  const server = createApplication({ repository: new PostgresRepository(database) });
  await server.app.listen({ host: config.host, port: config.port });
  logger.info("server listening", { host: config.host, port: config.port });
  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}
