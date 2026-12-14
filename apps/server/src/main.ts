import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import Redis from "ioredis";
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
import { Metrics } from "./observability/metrics.js";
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
import { MemoryResumeTokenStore, RedisResumeTokenStore, ResumeTokens, type ResumeTokenStore } from "./realtime/resumeTokens.js";
import { SocketHub } from "./realtime/socketHub.js";
import { RoomManager } from "./rooms/RoomManager.js";
import { SystemScheduler } from "./rooms/scheduler.js";
import { MemoryRoomStore, type RoomStore } from "./store/types.js";
import { MemoryServerRepository, type ServerRepository } from "./store/repository.js";
import { openDatabase } from "./db/client.js";
import { PostgresRepository } from "./store/postgresRepository.js";
import { RedisRoomStore } from "./store/redisRoomStore.js";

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

export function createApplication(options: {
  repository?: ServerRepository;
  roomStore?: RoomStore;
  socketAdapter?: ReturnType<typeof createAdapter>;
  resumeTokenStore?: ResumeTokenStore;
  instanceId?: string;
  hostDisconnectGraceMs?: number;
} = {}): QuizroomServer {
  const repository = options.repository ?? new MemoryServerRepository();
  const app = Fastify({ logger: false, bodyLimit: 1_000_000 });

  // The web app is deployed separately from this API, so explicitly allow its
  // configured origin for REST requests and browser preflights.
  app.addHook("onRequest", (request, reply, done) => {
    const origin = request.headers.origin;
    if (origin && config.webOrigins.includes(origin.replace(/\/$/, ""))) {
      reply.header("access-control-allow-origin", origin);
      reply.header("vary", "Origin");
    }
    if (request.method === "OPTIONS") {
      reply
        .header("access-control-allow-methods", "GET,POST,PUT,DELETE,OPTIONS")
        .header("access-control-allow-headers", "content-type,x-host-id,x-room-route")
        .header("access-control-max-age", "600")
        .code(204)
        .send();
      return;
    }
    done();
  });
  const io = new SocketIOServer(app.server, {
    maxHttpBufferSize: 64 * 1024,
    cors: { origin: config.webOrigins },
  });
  if (options.socketAdapter) io.adapter(options.socketAdapter);
  const scheduler = new SystemScheduler();
  const store = options.roomStore ?? new MemoryRoomStore();
  const hub = new SocketHub(io);
  const hostSockets = new Map<string, Set<string>>();
  const hostDisconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const hostIdentity = new HostIdentity(repository);
  const resumeTokens = new ResumeTokens(options.resumeTokenStore ?? new MemoryResumeTokenStore());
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
    ownerId: options.instanceId ?? config.instanceId,
    onRemove: (roomCode) => {
      const timer = hostDisconnectTimers.get(roomCode);
      if (timer) clearTimeout(timer);
      hostDisconnectTimers.delete(roomCode);
      hostSockets.delete(roomCode);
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
      void room.dispatch({ type: "game.pause", reason: "hostDisconnected" }).then(async () => {
        if (room.session.pauseReason === "hostDisconnected" && hostSockets.get(roomCode)?.size)
          await room.dispatch({ type: "game.resume" });
      }).catch((error: unknown) => logger.error("host disconnect pause failed", {
        roomCode,
        error: error instanceof Error ? error.message : String(error),
      }));
    }, options.hostDisconnectGraceMs ?? config.hostDisconnectGraceMs);
    timer.unref?.();
    hostDisconnectTimers.set(roomCode, timer);
  }

  async function reclaimHost(roomCode: string, socketId: string) {
    if (!hostSockets.get(roomCode)?.has(socketId)) return;
    const room = rooms.get(roomCode);
    if (room?.session.phase === "paused" && room.session.pauseReason === "hostDisconnected")
      await room.dispatch({ type: "game.resume" });
  }

  app.get("/healthz", async () => healthResponse());
  app.addHook("onReady", async () => rooms.ready());
  app.get("/metrics", async () => {
    const activeRooms = rooms.list();
    return metrics.snapshot(
      activeRooms.length,
      io.engine.clientsCount,
      Object.fromEntries(activeRooms.map((session) => [session.roomCode, rooms.get(session.roomCode)?.queueDepth ?? 0])),
    );
  });
  app.post<{ Body: { hostId?: unknown } }>("/api/hosts", async (request, reply) => {
    const hostId = await hostIdentity.identify(typeof request.body?.hostId === "string" ? request.body.hostId : undefined);
    if (!hostId) return reply.code(400).send({ error: "invalid_host_id", message: "hostId must use 1–100 letters, numbers, dots, underscores, or hyphens and cannot be . or .." });
    return reply.code(200).send({ hostId });
  });
  registerQuizRoutes(app, repository, hostIdentity);
  registerRoomRoutes(app, rooms, repository, hostIdentity);
  registerSessionRoutes(app, repository, hostIdentity);
  registerAdminRoutes(app, rooms, repository, io);

  const metrics = new Metrics();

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
          if (result.ok) metrics.acceptedMessage();
          else metrics.rejectedMessage();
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
    const answerStartedAt = message.type === "player.answer" || message.type === "player.buzz"
      ? Date.now()
      : undefined;
    const recordLatency = (result: SocketDispatchResult) => {
      if (answerStartedAt !== undefined && result.ok) metrics.recordAnswerLatency(Date.now() - answerStartedAt);
      return result;
    };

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
        const resumeToken = await resumeTokens.issue(roomCode, playerId);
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
      return recordLatency(result);
    });
  }

  async function resumePlayer(
    socket: Socket,
    token: string,
    expectedRoomCode: string | undefined,
    setState: (next: SocketState) => void,
  ) {
    const rebound = await resumeTokens.resolve(token);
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
      await rooms.ready();
      rooms.close();
      scheduler.close();
      await io.close();
      for (const timer of hostDisconnectTimers.values()) clearTimeout(timer);
      hostDisconnectTimers.clear();
      hostSockets.clear();
      await app.close();
      await store.close?.();
      await repository.close();
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const database = config.databaseUrl ? openDatabase(config.databaseUrl) : undefined;
  const redis = config.redisUrl ? new Redis(config.redisUrl) : undefined;
  const redisPublisher = redis?.duplicate();
  const redisSubscriber = redisPublisher?.duplicate();
  if (redis && redisPublisher && redisSubscriber)
    await Promise.all([redis.ping(), redisPublisher.ping(), redisSubscriber.ping()]);
  const server = createApplication({
    repository: database ? new PostgresRepository(database) : new MemoryServerRepository(),
    instanceId: config.instanceId,
    ...(redis && redisPublisher && redisSubscriber
      ? {
          roomStore: new RedisRoomStore(redis, config.instanceId),
          resumeTokenStore: new RedisResumeTokenStore(redis),
          socketAdapter: createAdapter(redisPublisher, redisSubscriber),
        }
      : {}),
  });
  await server.app.listen({ host: config.host, port: config.port });
  logger.info("server listening", {
    host: config.host,
    port: config.port,
    database: database ? "postgres" : "memory",
    roomStore: redis ? "redis" : "memory",
  });
  const shutdown = async () => {
    await server.close();
    await Promise.all([redisPublisher?.quit(), redisSubscriber?.quit()]);
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}
