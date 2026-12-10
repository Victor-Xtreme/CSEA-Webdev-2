import { io, type Socket } from "socket.io-client";
import { ClientMessageSchema, ServerMessageSchema, type ClientMessage, type ServerMessage } from "@quizroom/schema";
import { ClockSynchronizer } from "./clock.js";
import { loadResumeToken, saveResumeToken } from "./reconnect.js";
import { useRoomStore } from "./store.js";

export type MessageAck =
  | { ok: true; serverMessage?: ServerMessage }
  | { ok: false; code?: string; message?: string; handled?: false };

export interface RoomConnectionOptions {
  roomCode: string;
  role: "host" | "player" | "spectator" | "display";
  displayName?: string;
  hostToken?: string;
  resumeToken?: string;
  serverUrl?: string;
}

export interface RoomConnection {
  socket: Socket;
  send(message: ClientMessage): Promise<MessageAck>;
  disconnect(): void;
  syncClock(): void;
}

const serverUrl = () => import.meta.env.VITE_SERVER_URL || window.location.origin;

export function createRoomConnection(options: RoomConnectionOptions): RoomConnection {
  const roomCode = options.roomCode.trim().toUpperCase();
  const clock = new ClockSynchronizer();
  let pingSentAt: number | undefined;
  const socket = io(options.serverUrl ?? serverUrl(), {
    path: "/socket.io",
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    auth: options.role === "host"
      ? { roomCode, hostToken: options.hostToken }
      : {},
  });
  useRoomStore.getState().setRoom(roomCode, options.role);
  useRoomStore.getState().setStatus("connecting");

  socket.on("connect", () => {
    useRoomStore.getState().setStatus("connected");
    if (options.role === "host") return;
    const token = options.role === "player"
      ? options.resumeToken ?? loadResumeToken(roomCode)
      : undefined;
    const message: ClientMessage = token
      ? { type: "room.resume", data: { resumeToken: token } }
      : options.role === "player"
        ? {
          type: "room.join",
          data: { roomCode, role: "player", displayName: options.displayName ?? "Player" },
        }
        : {
            type: "room.join",
            data: {
              roomCode,
              role: options.role,
              displayName: options.displayName ?? (options.role === "display" ? "Display" : "Spectator"),
            },
          };
    void send(message).then((ack) => {
      if ("serverMessage" in ack && ack.serverMessage) applyMessage(ack.serverMessage);
      if (!ack.ok) {
        useRoomStore.getState().setError(ack.message ?? "Could not join this room");
        if (token) useRoomStore.getState().clearViews();
      }
    }).catch((error: unknown) => {
      useRoomStore.getState().setError(error instanceof Error ? error.message : "Connection failed");
    });
    syncClock();
  });
  socket.on("disconnect", () => useRoomStore.getState().setStatus("reconnecting"));
  socket.on("connect_error", (error) => {
    useRoomStore.getState().setStatus("reconnecting");
    useRoomStore.getState().setError(error.message);
  });
  socket.on("server.message", (raw: unknown) => {
    const parsed = ServerMessageSchema.safeParse(raw);
    if (!parsed.success) return;
    if (parsed.data.type === "pong" && pingSentAt !== undefined) {
      const receivedAt = Date.now();
      useRoomStore.getState().setClockOffset(clock.observe({
        sentAt: pingSentAt,
        receivedAt,
        serverTime: parsed.data.data.serverTime,
      }));
      pingSentAt = undefined;
    }
    applyMessage(parsed.data);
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
      useRoomStore.getState().setStatus("disconnected");
    },
  };
}

function applyMessage(message: ServerMessage) {
  useRoomStore.getState().applyServerMessage(message);
  const state = useRoomStore.getState();
  if (message.type === "room.joined" && message.data.resumeToken && state.roomCode)
    saveResumeToken(state.roomCode, message.data.resumeToken);
}
