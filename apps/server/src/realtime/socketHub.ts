import type { Server } from "socket.io";
import type { RealtimeHub } from "../effects/runEffects.js";
import { hostChannel, playerChannel, publicChannel } from "./channels.js";

export class SocketHub implements RealtimeHub {
  constructor(private readonly io: Server) {}

  publishPublic(roomCode: string, message: unknown) {
    this.io.to(publicChannel(roomCode)).emit("server.message", message);
  }

  publishHost(roomCode: string, message: unknown) {
    this.io.to(hostChannel(roomCode)).emit("server.message", message);
  }

  publishPlayer(_roomCode: string, playerId: string, message: unknown) {
    this.io.to(playerChannel(playerId)).emit("server.message", message);
  }

  publishRoom(roomCode: string, message: unknown) {
    this.io
      .to(publicChannel(roomCode))
      .to(hostChannel(roomCode))
      .emit("server.message", message);
  }
}
