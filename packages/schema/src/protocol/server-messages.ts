import { z } from "zod";
import { ProtocolErrorSchema } from "./errors.js";
import { PublicViewSchema } from "../views/public.js";
import { PrivatePlayerViewSchema } from "../views/private.js";
import { HostViewSchema } from "../views/host.js";
import { RevealViewSchema } from "../views/reveal.js";

const envelope = <T extends string, D extends z.ZodType>(type: T, data: D) =>
  z.object({ type: z.literal(type), requestId: z.uuid().optional(), data }).strict();

export const ServerMessageSchema = z.discriminatedUnion("type", [
  envelope("room.joined", z.object({ role: z.enum(["host", "player", "spectator", "display"]), playerId: z.string().optional(), resumeToken: z.string().optional(), revision: z.number().int() }).strict()),
  envelope("view.public", z.object({ revision: z.number().int(), view: PublicViewSchema }).strict()),
  envelope("view.private", z.object({ revision: z.number().int(), view: PrivatePlayerViewSchema }).strict()),
  envelope("view.host", z.object({ revision: z.number().int(), view: HostViewSchema }).strict()),
  envelope("view.reveal", z.object({ revision: z.number().int(), view: RevealViewSchema }).strict()),
  envelope("room.closed", z.object({ reason: z.string() }).strict()),
  envelope("protocol.error", ProtocolErrorSchema),
  envelope("pong", z.object({ serverTime: z.number().int() }).strict()),
]);

export type ServerMessage = z.infer<typeof ServerMessageSchema>;
