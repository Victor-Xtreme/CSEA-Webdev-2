import { create } from "zustand";
import type {
  HostView,
  PrivatePlayerView,
  PublicView,
  RevealView,
  ServerMessage,
} from "@quizroom/schema";

type ConnectionStatus = "idle" | "connecting" | "connected" | "reconnecting" | "disconnected";
type RoomRole = "host" | "player" | "spectator" | "display";

export interface RoomState {
  status: ConnectionStatus;
  role?: RoomRole;
  roomCode?: string;
  playerId?: string;
  resumeToken?: string;
  privateRevision: number;
  publicView?: PublicView;
  privateView?: PrivatePlayerView;
  hostView?: HostView;
  revealView?: RevealView;
  revealViews: RevealView[];
  clockOffsetMs: number;
  error?: string;
  setStatus(status: ConnectionStatus): void;
  setRoom(roomCode: string, role: RoomRole): void;
  applyServerMessage(message: ServerMessage): void;
  setClockOffset(offset: number): void;
  setError(error?: string): void;
  clearViews(): void;
  reset(): void;
}

const initialState = {
  status: "idle" as const,
  clockOffsetMs: 0,
  privateRevision: -1,
  revealViews: [] as RevealView[],
};

export function createRoomStore() {
  return create<RoomState>((set) => ({
  ...initialState,
  setStatus: (status) => set({ status }),
  setRoom: (roomCode, role) => set({
    roomCode, role, error: undefined, playerId: undefined, resumeToken: undefined,
    publicView: undefined, privateView: undefined, hostView: undefined, revealView: undefined, revealViews: [],
    privateRevision: -1,
  }),
  applyServerMessage: (message) => set((state) => {
    switch (message.type) {
      case "room.joined":
        return {
          role: message.data.role,
          ...(message.data.playerId ? { playerId: message.data.playerId } : {}),
          ...(message.data.resumeToken ? { resumeToken: message.data.resumeToken } : {}),
          error: undefined,
        };
      case "view.public":
        return message.data.revision < (state.publicView?.revision ?? -1)
          ? state
          : { publicView: message.data.view };
      case "view.private":
        return message.data.revision < state.privateRevision
          ? state
          : { privateView: message.data.view, privateRevision: message.data.revision };
      case "view.host":
        return message.data.revision < (state.hostView?.session.revision ?? -1)
          ? state
          : { hostView: message.data.view, publicView: message.data.view.public };
      case "view.reveal":
        return message.data.revision < (state.publicView?.revision ?? -1)
          ? state
          : {
              revealView: message.data.view,
              revealViews: [...state.revealViews.filter((view) => view.questionId !== message.data.view.questionId), message.data.view],
            };
      case "protocol.error":
        return { error: message.data.message };
      case "room.closed":
        return { status: "disconnected", error: message.data.reason };
      case "pong":
        return state;
    }
  }),
  setClockOffset: (clockOffsetMs) => set({ clockOffsetMs }),
  setError: (error) => set({ error }),
  clearViews: () => set({ publicView: undefined, privateView: undefined, hostView: undefined, revealView: undefined, revealViews: [], privateRevision: -1 }),
  reset: () => set({ ...initialState }),
  }));
}

export const useRoomStore = createRoomStore();

export function resetRoomStore() {
  useRoomStore.getState().reset();
}
