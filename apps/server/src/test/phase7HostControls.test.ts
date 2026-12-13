import { afterEach, describe, expect, it, vi } from "vitest";
import { createApplication, type QuizroomServer } from "../main.js";
import { createRoomConnection, type RoomConnection } from "../../../../apps/web/src/net/socket.js";
import { createRoomStore } from "../../../../apps/web/src/net/store.js";

const quiz = {
  schemaVersion: 1,
  title: "Phase seven controls",
  rounds: [{
    id: "round", title: "Round", segment: "everyone",
    questions: [
      { id: "one", type: "trueFalse", prompt: { text: "First?" }, correct: true },
      { id: "two", type: "trueFalse", prompt: { text: "Second?" }, correct: true },
    ],
  }],
};

let server: QuizroomServer | undefined;
let connections: RoomConnection[] = [];

afterEach(async () => {
  connections.forEach((connection) => connection.disconnect());
  connections = [];
  await server?.close();
  server = undefined;
  vi.unstubAllGlobals();
});

async function waitUntil(predicate: () => boolean, message: string) {
  const deadline = Date.now() + 5_000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("Phase 7 host controls", () => {
  it("pauses and resumes, skips, adjusts scores, kicks, and reclaims a host-disconnected room", async () => {
    server = createApplication({ hostDisconnectGraceMs: 100 });
    await server.app.listen({ host: "127.0.0.1", port: 0 });
    const address = server.app.server.address();
    if (!address || typeof address === "string") throw new Error("Server did not bind a TCP port");
    const storage = new Map<string, string>();
    vi.stubGlobal("window", {
      location: { origin: `http://127.0.0.1:${address.port}` },
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    });

    const hostId = "phase-seven-host";
    const roomName = "controls";
    const created = await server.app.inject({ method: "POST", url: "/api/rooms", headers: { "x-host-id": hostId }, payload: { quiz, roomName } });
    expect(created.statusCode).toBe(201);
    const room = server.rooms.getForHostAndName(hostId, roomName);
    if (!room) throw new Error("Room was not registered");
    const activeRoom = room;
    const url = `http://127.0.0.1:${address.port}`;
    const hostStore = createRoomStore();
    const playerStore = createRoomStore();
    let host = createRoomConnection({ hostId, roomName, role: "host", serverUrl: url, store: hostStore });
    const player = createRoomConnection({ hostId, roomName, role: "player", displayName: "Player", resumeToken: "", serverUrl: url, store: playerStore });
    connections.push(host, player);
    await waitUntil(() => Boolean(hostStore.getState().hostView && playerStore.getState().playerId), "Host and player did not connect");
    const playerId = playerStore.getState().playerId!;

    async function sendHost(command: "start" | "advance" | "pause" | "resume" | "skip", questionId?: string) {
      await waitUntil(() => hostStore.getState().hostView?.session.revision === activeRoom.session.revision, "Host view did not catch up");
      const expectedRevision = hostStore.getState().hostView!.session.revision;
      const result = await host.send({ type: "host.command", data: { command, ...(questionId ? { questionId } : {}), expectedRevision } });
      if (!result.ok) throw new Error(result.message ?? `${command} rejected`);
    }

    await sendHost("start");
    await waitUntil(() => activeRoom.session.questionRun?.questionId === "one", "First question did not open");
    await sendHost("pause");
    await waitUntil(() => activeRoom.session.phase === "paused", "Host pause did not take effect");
    await sendHost("resume");
    await waitUntil(() => activeRoom.session.phase === "running", "Host resume did not take effect");
    await sendHost("skip", "one");
    await waitUntil(() => activeRoom.session.questionRun?.questionId === "two", "Skip did not advance to question two");
    expect(activeRoom.session.ledger.some((entry) => entry.questionId === "one" && entry.kind === "void")).toBe(true);

    await waitUntil(() => hostStore.getState().hostView?.session.revision === activeRoom.session.revision, "Host view did not catch up before score adjustment");
    const adjustment = await host.send({ type: "host.adjustScore", data: { playerId, points: 7, reason: "Phase seven test", expectedRevision: hostStore.getState().hostView!.session.revision } });
    expect(adjustment.ok).toBe(true);
    await waitUntil(() => activeRoom.session.ledger.some((entry) => entry.playerId === playerId && entry.kind === "adjustment" && entry.points === 7), "Manual score adjustment was not recorded");

    const kick = await host.send({ type: "host.kickPlayer", data: { playerId, reason: "Testing host removal" } });
    expect(kick.ok).toBe(true);
    await waitUntil(() => activeRoom.session.kickedPlayerIds?.includes(playerId) === true, "Host kick did not take effect");

    host.disconnect();
    connections = connections.filter((connection) => connection !== host);
    await waitUntil(() => activeRoom.session.phase === "paused", "Room did not auto-pause after host disconnect grace");
    host = createRoomConnection({ hostId, roomName, role: "host", serverUrl: url, store: hostStore });
    connections.push(host);
    await waitUntil(() => hostStore.getState().hostView?.session.revision === activeRoom.session.revision && hostStore.getState().hostView?.session.phase === "running", "Reconnecting host did not resume its auto-paused room");

    await sendHost("pause");
    await waitUntil(() => activeRoom.session.phase === "paused", "Manual pause did not take effect");
    host.disconnect();
    connections = connections.filter((connection) => connection !== host);
    host = createRoomConnection({ hostId, roomName, role: "host", serverUrl: url, store: hostStore });
    connections.push(host);
    await waitUntil(() => hostStore.getState().hostView?.session.revision === activeRoom.session.revision && hostStore.getState().hostView?.session.phase === "paused", "Host reconnect incorrectly resumed a manually paused room");
  });
});
