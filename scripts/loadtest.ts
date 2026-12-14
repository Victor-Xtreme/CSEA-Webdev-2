import { io, type Socket } from "socket.io-client";
import { roomRouteKey } from "../packages/schema/src/ids.js";

const serverUrl = process.env.LOADTEST_URL ?? "http://localhost:8080";
const playerCount = parseIntEnv("LOADTEST_PLAYERS", 300, 1, 1000);
const hostId = process.env.LOADTEST_HOST_ID ?? `loadtest-${Date.now()}`;
const roomName = process.env.LOADTEST_ROOM ?? `run-${Date.now()}`;
const questionId = "load-question";
const route = roomRouteKey(hostId, roomName);
const clients: Socket[] = [];

function parseIntEnv(name: string, fallback: number, min: number, max: number) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max)
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return parsed;
}

function percentile(values: number[], fraction: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)]!;
}

function connectSocket(socket: Socket): Promise<void> {
  clients.push(socket);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Socket connection timed out")), 20_000);
    socket.once("connect", () => {
      clearTimeout(timeout);
      resolve();
    });
    socket.once("connect_error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    socket.connect();
  });
}

function send(socket: Socket, data: Record<string, unknown>): Promise<{ ok: boolean; message?: string }> {
  return new Promise((resolve, reject) => {
    socket.timeout(10_000).emit("client.message", data, (error: Error | null, result: { ok?: boolean; message?: string }) => {
      if (error) reject(error);
      else resolve({ ok: Boolean(result?.ok), message: result?.message });
    });
  });
}

async function main() {
  const response = await fetch(`${serverUrl}/api/rooms`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-host-id": hostId,
      "x-room-route": route,
    },
    body: JSON.stringify({
      roomName,
      quiz: {
        schemaVersion: 1,
        title: "Room load test",
        defaults: { timeLimitSec: 3600, scoring: { correct: 1, incorrect: 0, noAnswer: 0, speed: { mode: "none" } } },
        rounds: [{ id: "load-round", title: "Load", segment: "everyone", questions: [
          { id: questionId, type: "trueFalse", prompt: { text: "Load test question" }, correct: true },
        ] }],
      },
    }),
  });
  if (!response.ok) throw new Error(`Room creation failed (${response.status}): ${await response.text()}`);

  const host = io(serverUrl, {
    path: "/socket.io",
    query: { route },
    auth: { hostId, roomName },
    transports: ["websocket"],
    reconnection: false,
  });
  let hostRevision = 0;
  let joinedPlayerCount = 0;
  host.on("server.message", (message: { type?: string; data?: { revision?: number; view?: { public?: { players?: unknown[] } } } }) => {
    if (message.type === "view.host" && typeof message.data?.revision === "number") {
      hostRevision = message.data.revision;
      joinedPlayerCount = message.data.view?.public?.players?.length ?? 0;
    }
  });
  await connectSocket(host);

  const playerViewTimes: number[] = [];
  let resolveViews: (() => void) | undefined;
  const allViews = new Promise<void>((resolve) => { resolveViews = resolve; });
  const playerSockets = Array.from({ length: playerCount }, (_, index) => {
    const socket = io(serverUrl, {
      path: "/socket.io",
      query: { route },
      transports: ["websocket"],
      reconnection: false,
    });
    socket.on("server.message", (message: { type?: string; data?: { view?: { phase?: string; question?: { content?: { questionId?: string } } } } }) => {
      if (message.type !== "view.public" || message.data?.view?.phase !== "running" || message.data?.view?.question?.content?.questionId !== questionId) return;
      playerViewTimes.push(Date.now());
      if (playerViewTimes.length === playerCount) resolveViews?.();
    });
    return { socket, index };
  });

  const joinStartedAt = Date.now();
  await Promise.all(playerSockets.map(async ({ socket, index }) => {
    await connectSocket(socket);
    const result = await send(socket, {
      type: "room.join",
      data: { hostId, roomName, role: "player", displayName: `Load ${index + 1}` },
    });
    if (!result.ok) throw new Error(`Player ${index + 1} failed to join: ${result.message ?? "unknown error"}`);
  }));
  const joinElapsedMs = Date.now() - joinStartedAt;

  const rosterDeadline = Date.now() + 10_000;
  while (joinedPlayerCount !== playerCount) {
    if (Date.now() >= rosterDeadline) throw new Error(`Host roster contains ${joinedPlayerCount}/${playerCount} players`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  const commandStartedAt = Date.now();
  const started = await send(host, {
    type: "host.command",
    data: { command: "start", expectedRevision: hostRevision },
  });
  if (!started.ok) throw new Error(`Could not start game: ${started.message ?? "unknown error"}`);
  let viewTimeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      allViews,
      new Promise<never>((_, reject) => {
        viewTimeout = setTimeout(() => reject(new Error(`Only ${playerViewTimes.length}/${playerCount} players received the question view`)), 30_000);
        viewTimeout.unref?.();
      }),
    ]);
  } finally {
    if (viewTimeout) clearTimeout(viewTimeout);
  }
  const firstViewAt = Math.min(...playerViewTimes);
  const viewLatencies = playerViewTimes.map((at) => at - commandStartedAt);
  console.log(JSON.stringify({
    serverUrl,
    playerCount,
    room: `${hostId}/${roomName}`,
    playerJoinTimeMs: joinElapsedMs,
    questionViewLatencyMs: {
      first: firstViewAt - commandStartedAt,
      p50: percentile(viewLatencies, 0.50),
      p95: percentile(viewLatencies, 0.95),
      allPlayersReceived: playerViewTimes.length,
    },
  }, null, 2));

  const ended = await new Promise<{ ok: boolean }>((resolve, reject) => {
    host.timeout(10_000).emit("client.message", {
      type: "host.command",
      data: { command: "end" },
    }, (error: Error | null, result: { ok?: boolean }) => {
      if (error) reject(error);
      else resolve({ ok: Boolean(result?.ok) });
    });
  });
  if (!ended.ok) console.warn("Load test finished, but the host could not end the game");
}

try {
  await main();
} finally {
  for (const client of clients) client.disconnect();
}
