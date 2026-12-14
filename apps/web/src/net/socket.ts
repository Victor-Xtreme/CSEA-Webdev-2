import { io, type Socket } from "socket.io-client";
import { ClientMessageSchema, ServerMessageSchema, roomRouteKey, type ClientMessage, type ServerMessage } from "@quizroom/schema";
import { ClockSynchronizer } from "./clock.js";
import { loadResumeToken, saveResumeToken } from "./reconnect.js";
import { useRoomStore } from "./store.js";

export type MessageAck =
  | { ok: true; serverMessage?: ServerMessage }
  | { ok: false; code?: string; message?: string; handled?: false };

export interface RoomConnectionOptions {
  hostId: string;
  roomName: string;
  role: "host" | "player" | "spectator" | "display";
  displayName?: string;
  resumeToken?: string;
  serverUrl?: string;
  store?: typeof useRoomStore;
}

export interface RoomConnection {
  socket: Socket;
  send(message: ClientMessage): Promise<MessageAck>;
  disconnect(): void;
  syncClock(): void;
}

const viteEnvironment = (import.meta as ImportMeta & { env: { VITE_SERVER_URL?: string } }).env;
const serverUrl = () => viteEnvironment.VITE_SERVER_URL || window.location.origin;

export function createRoomConnection(options: RoomConnectionOptions): RoomConnection {
  const roomName = options.roomName.trim();
  const roomKey = `${options.hostId}\u0000${roomName.toLowerCase()}`;
  const store = options.store ?? useRoomStore;
  const clock = new ClockSynchronizer();
  let pingSentAt: number | undefined;
  const socket = io(options.serverUrl ?? serverUrl(), {
    path: "/socket.io",
    query: { route: roomRouteKey(options.hostId, roomName) },
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    auth: options.role === "host"
      ? { roomName, hostId: options.hostId }
      : {},
  });
  store.getState().setRoom(roomKey, options.role);
  store.getState().setStatus("connecting");

  socket.on("connect", () => {
    store.getState().setStatus("connected");
    if (options.role === "host") return;
    const token = options.role === "player"
      ? options.resumeToken ?? loadResumeToken(roomKey)
      : undefined;
    const message: ClientMessage = token
      ? { type: "room.resume", data: { resumeToken: token } }
      : options.role === "player"
        ? {
          type: "room.join",
          data: { hostId: options.hostId, roomName, role: "player", displayName: options.displayName ?? "Player" },
        }
        : {
            type: "room.join",
            data: {
              hostId: options.hostId,
              roomName,
              role: options.role,
              displayName: options.displayName ?? (options.role === "display" ? "Display" : "Spectator"),
            },
          };
    void send(message).then((ack) => {
      if ("serverMessage" in ack && ack.serverMessage) applyMessage(ack.serverMessage, store);
      if (!ack.ok) {
        store.getState().setError(ack.message ?? "Could not join this room");
        if (token) store.getState().clearViews();
      }
    }).catch((error: unknown) => {
      store.getState().setError(error instanceof Error ? error.message : "Connection failed");
    });
    syncClock();
  });
  socket.on("disconnect", () => store.getState().setStatus("reconnecting"));
  socket.on("connect_error", (error) => {
    store.getState().setStatus("reconnecting");
    store.getState().setError(error.message);
  });
  socket.on("server.message", (raw: unknown) => {
    const parsed = ServerMessageSchema.safeParse(raw);
    if (!parsed.success) {
      console.error("Rejected an incompatible server message", parsed.error.issues);
      store.getState().setError("The server sent room data this page could not read. Restart the server, then reload this page.");
      return;
    }
    if (parsed.data.type === "pong" && pingSentAt !== undefined) {
      const receivedAt = Date.now();
      store.getState().setClockOffset(clock.observe({
        sentAt: pingSentAt,
        receivedAt,
        serverTime: parsed.data.data.serverTime,
      }));
      pingSentAt = undefined;
    }
    applyMessage(parsed.data, store);
  });

  async function send(raw: ClientMessage): Promise<MessageAck> {
    const parsed = ClientMessageSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, code: "BAD_REQUEST", message: "Invalid message" };
    return new Promise((resolve, reject) => {
      socket.timeout(10_000).emit("client.message", parsed.data, (error: Error | null, response: MessageAck) => {
        if (error) reject(error);
        else resolve(response);
      });
    });
  }

  function syncClock() {
    if (!socket.connected || pingSentAt !== undefined) return;
    pingSentAt = Date.now();
    socket.emit("time.sync");
  }

  const clockTimer = window.setInterval(syncClock, 15_000);
  socket.connect();

  return {
    socket,
    send,
    syncClock,
    disconnect() {
      window.clearInterval(clockTimer);
      socket.disconnect();
      store.getState().setStatus("disconnected");
    },
  };
}

function applyMessage(message: ServerMessage, store: typeof useRoomStore) {
  store.getState().applyServerMessage(message);
  const state = store.getState();
  if (message.type === "room.joined" && message.data.resumeToken && state.roomKey)
    saveResumeToken(state.roomKey, message.data.resumeToken);
}
