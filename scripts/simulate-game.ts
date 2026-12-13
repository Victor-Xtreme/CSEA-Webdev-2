import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createApplication } from "../apps/server/src/main.js";

const ACK_TIMEOUT_MS = 15_000;
const SOCKET_TIMEOUT_MS = 15_000;

type ServerMessage = {
  type: string;
  data: Record<string, unknown>;
};
type ClientMessage = { type: string; data: Record<string, unknown> };
type Ack = { ok?: boolean; code?: string; message?: string; serverMessage?: ServerMessage };

class SimulationClient {
  #socket?: WebSocket;
  #nextAckId = 0;
  #acks = new Map<number, (value: Ack) => void>();
  #messages: ServerMessage[] = [];
  #waiters = new Set<{
    predicate: (message: ServerMessage) => boolean;
    resolve: (message: ServerMessage) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();

  constructor(private readonly url: string) {}

  async connect(auth: Record<string, string> = {}) {
    if (this.#socket) throw new Error("Client is already connected");
    const socket = new WebSocket(this.url);
    this.#socket = socket;

    await new Promise<void>((resolveConnect, rejectConnect) => {
      const timeout = setTimeout(
        () => rejectConnect(new Error("Socket.IO connection timed out")),
        SOCKET_TIMEOUT_MS,
      );
      const fail = (error: Error) => {
        clearTimeout(timeout);
        rejectConnect(error);
      };
      socket.addEventListener("error", () => fail(new Error("WebSocket connection failed")), { once: true });
      socket.addEventListener("close", () => fail(new Error("Socket.IO disconnected during connection")), { once: true });
      socket.addEventListener("message", (event) => {
        const packet = String(event.data);
        if (packet.startsWith("0")) {
          socket.send(`40${JSON.stringify(auth)}`);
        } else if (packet.startsWith("40")) {
          clearTimeout(timeout);
          resolveConnect();
        } else {
          this.#receive(packet);
        }
      });
    });

    // Let the server finish its async connection authentication and attach event handlers.
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 10));
  }

  async message(message: ClientMessage): Promise<Ack> {
    const socket = this.#socket;
    if (!socket || socket.readyState !== WebSocket.OPEN)
      throw new Error("Socket.IO client is not connected");
    const id = this.#nextAckId++;
    const result = new Promise<Ack>((resolveAck, rejectAck) => {
      const timer = setTimeout(() => {
        this.#acks.delete(id);
        rejectAck(new Error(`Timed out waiting for acknowledgement to ${message.type}`));
      }, ACK_TIMEOUT_MS);
      this.#acks.set(id, (ack) => {
        clearTimeout(timer);
        resolveAck(ack);
      });
    });
    socket.send(`42${id}${JSON.stringify(["client.message", message])}`);
    const ack = await result;
    if (!ack.ok) throw new Error(`Message ${message.type} failed: ${ack.code ?? ack.message ?? "unknown error"}`);
    return ack;
  }

  waitFor(predicate: (message: ServerMessage) => boolean, timeoutMs = SOCKET_TIMEOUT_MS) {
    const existing = this.#messages.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise<ServerMessage>((resolveMessage, rejectMessage) => {
      const waiter = {
        predicate,
        resolve: resolveMessage,
        reject: rejectMessage,
        timer: setTimeout(() => {
          this.#waiters.delete(waiter);
          rejectMessage(new Error("Timed out waiting for server message"));
        }, timeoutMs),
      };
      this.#waiters.add(waiter);
    });
  }

  hasMessage(predicate: (message: ServerMessage) => boolean) {
    return this.#messages.some(predicate);
  }

  async close() {
    const socket = this.#socket;
    this.#socket = undefined;
    if (!socket || socket.readyState === WebSocket.CLOSED) return;
    await new Promise<void>((resolveClose) => {
      const timeout = setTimeout(resolveClose, 1000);
      socket.addEventListener("close", () => {
        clearTimeout(timeout);
        resolveClose();
      }, { once: true });
      socket.close();
    });
  }

  #receive(packet: string) {
    if (packet === "2") {
      this.#socket?.send("3");
      return;
    }
    if (packet.startsWith("43")) {
      const match = /^43(\d+)(\[.*)$/s.exec(packet);
      if (!match) return;
      const id = Number(match[1]);
      const [ack] = JSON.parse(match[2]!) as [Ack];
      this.#acks.get(id)?.(ack);
      this.#acks.delete(id);
      return;
    }
    if (!packet.startsWith("42")) return;
    const [eventName, message] = JSON.parse(packet.slice(2)) as [string, ServerMessage];
    if (eventName !== "server.message") return;
    this.#messages.push(message);
    if (this.#messages.length > 512) this.#messages.splice(0, 256);
    for (const waiter of this.#waiters) {
      if (!waiter.predicate(message)) continue;
      clearTimeout(waiter.timer);
      this.#waiters.delete(waiter);
      waiter.resolve(message);
    }
  }
}

const quiz = (title: string, answer: boolean) => ({
  schemaVersion: 1,
  title,
  defaults: {
    timeLimitSec: 60,
    scoring: {
      correct: 10,
      incorrect: 0,
      noAnswer: 0,
      speed: { mode: "none" },
    },
  },
  rounds: [{
    id: "round-1",
    title: "Everyone round",
    segment: "everyone",
    closeWhenAllAnswered: true,
    questions: [1, 2].map((number) => ({
      id: `question-${number}`,
      type: "trueFalse",
      prompt: { text: `Question ${number}: select true` },
      correct: answer,
    })),
  }],
});

async function waitUntil(predicate: () => boolean, message: string) {
  const deadline = Date.now() + SOCKET_TIMEOUT_MS;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error(message);
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 10));
  }
}

async function createRoom(baseUrl: string, hostId: string, roomName: string, title: string, answer: boolean) {
  const response = await fetch(`${baseUrl}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-host-id": hostId },
    body: JSON.stringify({ quiz: quiz(title, answer), roomName }),
  });
  if (!response.ok) throw new Error(`Could not create ${title}: ${response.status}`);
  return response.json() as Promise<{ hostId: string; roomName: string; sessionId: string }>;
}

async function createHostClient(url: string, hostId: string, roomName: string) {
  const client = new SimulationClient(url);
  await client.connect({ hostId, roomName });
  await client.waitFor((message) => message.type === "room.joined" && message.data.role === "host");
  return client;
}

async function joinPlayer(client: SimulationClient, hostId: string, roomName: string, displayName: string) {
  const ack = await client.message({
    type: "room.join",
    data: { hostId, roomName, displayName, role: "player" },
  });
  const joined = ack.serverMessage?.data;
  if (!joined || typeof joined.playerId !== "string" || typeof joined.resumeToken !== "string")
    throw new Error(`Join response for ${displayName} was incomplete`);
  return { playerId: joined.playerId, resumeToken: joined.resumeToken };
}

async function answerQuestion(client: SimulationClient, questionId: string, answer: boolean) {
  await client.message({ type: "player.answer", data: { questionId, answer } });
}

export interface SimulationSummary {
  bots: number;
  rooms: number;
  resumedMidQuestion: boolean;
  primaryScores: number[];
  concurrentRoomRemainedIsolated: boolean;
}

export async function runSimulation(botCount = 50): Promise<SimulationSummary> {
  if (!Number.isInteger(botCount) || botCount < 2 || botCount > 100)
    throw new Error("botCount must be an integer between 2 and 100");
  const server = createApplication();
  const clients: SimulationClient[] = [];
  try {
    await server.app.listen({ host: "127.0.0.1", port: 0 });
    const address = server.app.server.address();
    if (!address || typeof address === "string") throw new Error("Server has no TCP address");
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const socketUrl = `ws://127.0.0.1:${address.port}/socket.io/?EIO=4&transport=websocket`;

    const primary = await createRoom(baseUrl, "simulation-host-primary", "primary", "Primary simulation", true);
    const secondary = await createRoom(baseUrl, "simulation-host-secondary", "secondary", "Concurrent simulation", false);
    const primaryHost = await createHostClient(socketUrl, primary.hostId, primary.roomName);
    const secondaryHost = await createHostClient(socketUrl, secondary.hostId, secondary.roomName);
    clients.push(primaryHost, secondaryHost);

    const primaryBots = await Promise.all(Array.from({ length: botCount }, async (_, index) => {
      const client = new SimulationClient(socketUrl);
      await client.connect();
      const identity = await joinPlayer(client, primary.hostId, primary.roomName, `Bot ${index + 1}`);
      clients.push(client);
      return { client, ...identity };
    }));
    const secondaryBots = await Promise.all([1, 2].map(async (index) => {
      const client = new SimulationClient(socketUrl);
      await client.connect();
      await joinPlayer(client, secondary.hostId, secondary.roomName, `Other ${index}`);
      clients.push(client);
      return client;
    }));

    const primaryRoom = server.rooms.getForHostAndName(primary.hostId, primary.roomName);
    const secondaryRoom = server.rooms.getForHostAndName(secondary.hostId, secondary.roomName);
    if (!primaryRoom || !secondaryRoom) throw new Error("Created rooms are missing from the manager");
    if (Object.keys(primaryRoom.session.players).length !== botCount)
      throw new Error(`Expected ${botCount} primary players`);

    await primaryHost.message({ type: "host.command", data: { command: "start" } });
    const questionOne = primaryRoom.session.questionRun?.questionId;
    if (!questionOne) throw new Error("Primary game did not open its first question");

    const reconnectingBot = primaryBots[0]!;
    await reconnectingBot.client.close();
    await waitUntil(
      () => primaryRoom.session.players[reconnectingBot.playerId]?.connected === false,
      "Disconnect was not applied to the player",
    );

    await Promise.all(primaryBots.slice(1).map(({ client }) => answerQuestion(client, questionOne, true)));
    const resumedClient = new SimulationClient(socketUrl);
    clients.push(resumedClient);
    await resumedClient.connect();
    const resumeAck = await resumedClient.message({
      type: "room.resume",
      data: { resumeToken: reconnectingBot.resumeToken },
    });
    if (resumeAck.serverMessage?.data.playerId !== reconnectingBot.playerId)
      throw new Error("Reconnected bot resumed as a different player");
    await answerQuestion(resumedClient, questionOne, true);
    await waitUntil(
      () => primaryRoom.session.questionRun?.phase === "revealed",
      "First question did not reveal after all bots answered",
    );

    await primaryHost.message({ type: "host.command", data: { command: "advance" } });
    const questionTwo = primaryRoom.session.questionRun?.questionId;
    if (!questionTwo) throw new Error("Primary game did not advance to its second question");
    await Promise.all(primaryBots.slice(1).map(({ client }) => answerQuestion(client, questionTwo, true)));
    await answerQuestion(resumedClient, questionTwo, true);
    await waitUntil(
      () => primaryRoom.session.questionRun?.phase === "revealed",
      "Second question did not reveal after all bots answered",
    );
    await primaryHost.message({ type: "host.command", data: { command: "advance" } });
    await waitUntil(() => primaryRoom.session.phase === "ended", "Primary game did not end after its final question");

    const primaryScores = Object.keys(primaryRoom.session.players).map((playerId) =>
      primaryRoom.session.ledger
        .filter((entry) => entry.playerId === playerId && entry.kind === "award" && !entry.voided)
        .reduce((total, entry) => total + entry.points, 0),
    );
    const expectedScore = 20;
    if (primaryScores.some((score) => score !== expectedScore))
      throw new Error(`Expected every primary bot to score ${expectedScore}; got ${primaryScores.join(",")}`);

    const isolated = secondaryRoom.session.phase === "lobby" &&
      secondaryRoom.session.ledger.length === 0 &&
      secondaryBots.every((client) =>
        client.hasMessage((message) =>
          message.type === "view.public" &&
          typeof message.data.view === "object" &&
          message.data.view !== null &&
          "sessionId" in message.data.view &&
          message.data.view.sessionId === secondary.sessionId,
        ) && !client.hasMessage((message) =>
          message.type === "view.public" &&
          typeof message.data.view === "object" &&
          message.data.view !== null &&
          "sessionId" in message.data.view &&
          message.data.view.sessionId === primary.sessionId,
        ),
      );
    if (!isolated) throw new Error("The concurrent room changed while the primary game ran");

    return {
      bots: botCount,
      rooms: server.rooms.list().length,
      resumedMidQuestion: true,
      primaryScores,
      concurrentRoomRemainedIsolated: isolated,
    };
  } finally {
    await Promise.all(clients.map((client) => client.close()));
    await server.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const botCount = Number(process.argv[2] ?? 50);
  const summary = await runSimulation(botCount);
  console.log(JSON.stringify(summary, null, 2));
}
