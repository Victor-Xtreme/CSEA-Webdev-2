import { afterEach, describe, expect, it, vi } from "vitest";
import { createApplication, type QuizroomServer } from "../../../../apps/server/src/main.js";
import { useRoomStore } from "./store.js";
import { createRoomConnection } from "./socket.js";

const quiz = {
  schemaVersion: 1,
  title: "Reconnect integration",
  defaults: { timeLimitSec: 30, scoring: { correct: 10, incorrect: 0, speed: { mode: "none" } } },
  rounds: [{
    id: "round-1", title: "Round one", segment: "everyone", closeWhenAllAnswered: true,
    questions: [{ id: "question-1", type: "trueFalse", prompt: { text: "Ready?" }, correct: true }],
  }],
};

let server: QuizroomServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
  useRoomStore.getState().reset();
  vi.unstubAllGlobals();
});

async function waitUntil(predicate: () => boolean, message: string) {
  const deadline = Date.now() + 8_000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("web Socket.IO client", () => {
  it("resumes a player and answers after a mid-question disconnect", async () => {
    server = createApplication();
    await server.app.listen({ host: "127.0.0.1", port: 0 });
    const address = server.app.server.address();
    if (!address || typeof address === "string") throw new Error("Server did not bind a TCP port");
    const localStorage = new Map<string, string>();
    const sessionStorage = new Map<string, string>();
    vi.stubGlobal("window", {
      location: { origin: `http://127.0.0.1:${address.port}` },
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      localStorage: {
        getItem: (key: string) => localStorage.get(key) ?? null,
        setItem: (key: string, value: string) => localStorage.set(key, value),
        removeItem: (key: string) => localStorage.delete(key),
      },
      sessionStorage: {
        getItem: (key: string) => sessionStorage.get(key) ?? null,
        setItem: (key: string, value: string) => sessionStorage.set(key, value),
        removeItem: (key: string) => sessionStorage.delete(key),
      },
    });

    const hostId = "reconnect-host";
    const roomName = "reconnect-room";
    await server.app.inject({ method: "POST", url: "/api/rooms", headers: { "x-host-id": hostId }, payload: { quiz, roomName } });
    const room = server.rooms.getForHostAndName(hostId, roomName);
    if (!room) throw new Error("Created room was not registered");

    const roomStorageKey = `${hostId}\u0000${roomName}`;
    const firstConnection = createRoomConnection({ hostId, roomName, role: "player", displayName: "Refreshed player", serverUrl: `http://127.0.0.1:${address.port}` });
    try {
      await waitUntil(() => Boolean(useRoomStore.getState().playerId && useRoomStore.getState().resumeToken), "Player did not join the room");
      const playerId = useRoomStore.getState().playerId!;
      const resumeToken = useRoomStore.getState().resumeToken!;
      expect(sessionStorage.get(`quizroom.resume:${roomStorageKey}`)).toBe(resumeToken);

      await room.dispatch({ type: "game.start" });
      const questionId = room.session.questionRun?.questionId;
      if (!questionId) throw new Error("The game did not open a question");
      firstConnection.disconnect();
      await waitUntil(() => room.session.players[playerId]?.connected === false, "Server did not observe the disconnect");

      const resumedConnection = createRoomConnection({ hostId, roomName, role: "player", displayName: "Refreshed player", serverUrl: `http://127.0.0.1:${address.port}` });
      try {
        await waitUntil(() => room.session.players[playerId]?.connected === true, "Player did not resume from the saved token");
        await waitUntil(() => useRoomStore.getState().playerId === playerId, "Client did not receive the resumed player identity");
        const ack = await resumedConnection.send({ type: "player.answer", data: { questionId, answer: true } });
        expect(ack.ok).toBe(true);
        await waitUntil(() => room.session.questionRun?.phase === "revealed", "Answer did not reveal the question");
        expect(room.session.ledger.filter((entry) => entry.playerId === playerId && entry.kind === "award").reduce((sum, entry) => sum + entry.points, 0)).toBe(10);
      } finally {
        resumedConnection.disconnect();
      }
    } finally {
      firstConnection.disconnect();
    }
  }, 15_000);
});
