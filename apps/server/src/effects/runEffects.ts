import {
  projectHost,
  projectPrivate,
  projectPublic,
  projectReveal,
  type Command,
  type Effect,
} from "@quizroom/engine";
import { ServerMessageSchema, type Session } from "@quizroom/schema";
import type { RoomStore } from "../store/types.js";
import type { Scheduler } from "../rooms/scheduler.js";
import type { ServerRepository } from "../store/repository.js";

export interface RealtimeHub {
  publishPublic(roomCode: string, message: unknown): void;
  publishHost(roomCode: string, message: unknown): void;
  publishPlayer(roomCode: string, playerId: string, message: unknown): void;
  publishRoom(roomCode: string, message: unknown): void;
}

export interface EffectRunnerOptions {
  store: RoomStore;
  scheduler: Scheduler;
  hub: RealtimeHub;
  repository?: ServerRepository;
  now?: () => number;
  log?: (
    level: "info" | "warn",
    message: string,
    context?: Record<string, unknown>,
  ) => void;
}

export function createEffectRunner(options: EffectRunnerOptions) {
  const now = options.now ?? Date.now;
  return async (
    session: Session,
    effects: Effect[],
    dispatch: (command: Command) => Promise<void>,
  ): Promise<void> => {
    for (const effect of effects) {
      switch (effect.type) {
        case "broadcast": {
          const revision = session.revision;
          if (effect.channel === "public")
            options.hub.publishPublic(
              session.roomCode,
              ServerMessageSchema.parse({
                type: "view.public",
                data: { revision, view: projectPublic(session) },
              }),
            );
          else if (effect.channel === "host")
            options.hub.publishHost(
              session.roomCode,
              ServerMessageSchema.parse({
                type: "view.host",
                data: { revision, view: projectHost(session) },
              }),
            );
          else if (effect.channel === "players") {
            for (const player of Object.values(session.players))
              if (player.connected)
                options.hub.publishPlayer(
                  session.roomCode,
                  player.id,
                  ServerMessageSchema.parse({
                    type: "view.private",
                    data: {
                      revision,
                      view: projectPrivate(session, player.id),
                    },
                  }),
                );
          } else {
            const view = projectReveal(session, now(), effect.questionId);
            if (view)
              options.hub.publishRoom(
                session.roomCode,
                ServerMessageSchema.parse({
                  type: "view.reveal",
                  data: { revision, view },
                }),
              );
          }
          break;
        }
        case "scheduleTimer":
          options.scheduler.schedule(effect.id, effect.at, () =>
            dispatch({
              type: "timer.fired",
              timerId: effect.id,
              purpose: effect.purpose,
            }),
          );
          break;
        case "cancelTimer":
          options.scheduler.cancel(effect.id);
          break;
        case "persist":
          await options.store.put(session);
          await options.repository?.updateSessionMetadata(session.id, {
            status: session.phase,
            startedAt: session.startedAt === null ? null : new Date(session.startedAt),
            endedAt: session.finishedAt === null ? null : new Date(session.finishedAt),
          });
          break;
        case "protocolError":
          options.hub.publishPlayer(
            session.roomCode,
            effect.playerId,
            ServerMessageSchema.parse({
              type: "protocol.error",
              data: { code: effect.code, message: effect.message },
            }),
          );
          break;
        case "log":
          options.log?.(effect.level, effect.message, effect.context);
          break;
      }
    }
  };
}
