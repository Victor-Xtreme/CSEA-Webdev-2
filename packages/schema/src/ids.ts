import { z } from "zod";

const opaqueId = z.string().min(1).max(128);

export const PlayerIdSchema = opaqueId;
export const QuestionIdSchema = opaqueId;
export const RoundIdSchema = opaqueId;
export const SessionIdSchema = opaqueId;
export const RoomCodeSchema = z
  .string()
  .trim()
  .min(4)
  .max(12)
  .regex(/^[A-Z0-9]+$/i);
export const TokenSchema = z.string().min(16).max(512);

export type PlayerId = z.infer<typeof PlayerIdSchema>;
export type QuestionId = z.infer<typeof QuestionIdSchema>;
export type RoundId = z.infer<typeof RoundIdSchema>;
export type SessionId = z.infer<typeof SessionIdSchema>;
export type RoomCode = z.infer<typeof RoomCodeSchema>;
export type Token = z.infer<typeof TokenSchema>;

/** Stable, public affinity key used by the proxy to route all traffic for one room together. */
export function roomRouteKey(hostId: string, roomName: string): string {
  const encode = (value: string) => {
    const bytes = new TextEncoder().encode(value);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  };
  return `${encode(hostId.trim())}.${encode(roomName.trim().toLowerCase())}`;
}
