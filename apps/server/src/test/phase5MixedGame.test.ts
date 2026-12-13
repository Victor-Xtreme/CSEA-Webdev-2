import { afterEach, describe, expect, it, vi } from "vitest";
import { createApplication, type QuizroomServer } from "../main.js";
import { createRoomConnection, type RoomConnection } from "../../../../apps/web/src/net/socket.js";
import { createRoomStore } from "../../../../apps/web/src/net/store.js";

const mixedQuiz = {
  schemaVersion: 1,
  title: "Phase five showcase",
  defaults: { timeLimitSec: 30, scoring: { correct: 10, incorrect: 0, noAnswer: 0, speed: { mode: "none" } } },
  rounds: [
    {
      id: "everyone", title: "Everyone", segment: "everyone", closeWhenAllAnswered: true,
      questions: [
        { id: "judged", type: "text", prompt: { text: "Type yes" }, accepted: ["yes"], judge: "host" },
        { id: "hinted", type: "trueFalse", prompt: { text: "The sky can look blue" }, correct: true, hints: ["Look up", "Light scatters"] },
        { id: "multi", type: "mcq", prompt: { text: "Choose the two letters" }, options: [
          { id: "a", text: "A" }, { id: "pinned", text: "B", pinned: true }, { id: "c", text: "C" },
        ], correct: ["a", "c"], settings: { shuffleOptions: true } },
      ],
    },
    {
      id: "turns", title: "Pass it on", segment: "roundRobin",
      turn: { order: "sequential", passTo: ["selected"], allowCancel: true, maxPasses: 2, onAllPassed: "reveal", onWrong: "close" },
      questions: [{ id: "turn-question", type: "trueFalse", prompt: { text: "Pass this to a friend" }, correct: true, settings: { scoring: { correct: 0, incorrect: 0, noAnswer: 0 } } }],
    },
    {
      id: "tie", title: "Tie-break", segment: "buzzer", tiebreak: true,
      buzz: { answerWindowSec: 10, lockoutAfterWrong: true },
      questions: [{ id: "buzz-question", type: "trueFalse", prompt: { text: "First to answer wins" }, correct: true }],
    },
  ],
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
  const deadline = Date.now() + 10_000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("Phase 5 mixed-game flow", () => {
  it("runs judged, hinted, multi-select, round-robin, and buzzer tie-break questions with a display", async () => {
    server = createApplication();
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
    const hostId = "mixed-game-host";
    const roomName = "mixed-game";
    const created = await server.app.inject({ method: "POST", url: "/api/rooms", headers: { "x-host-id": hostId }, payload: { quiz: mixedQuiz, roomName } });
    expect(created.statusCode).toBe(201);
    const room = server.rooms.getForHostAndName(hostId, roomName);
    if (!room) throw new Error("Quiz room was not registered");
    const activeRoom = room;
    const serverUrl = `http://127.0.0.1:${address.port}`;

    const hostStore = createRoomStore();
    const displayStore = createRoomStore();
    const firstStore = createRoomStore();
    const secondStore = createRoomStore();
    const host = createRoomConnection({ hostId, roomName, role: "host", serverUrl, store: hostStore });
    const display = createRoomConnection({ hostId, roomName, role: "display", serverUrl, store: displayStore });
    // Each simulated player is a separate browser profile; don't share the test window's resume token.
    const first = createRoomConnection({ hostId, roomName, role: "player", displayName: "First", resumeToken: "", serverUrl, store: firstStore });
    const second = createRoomConnection({ hostId, roomName, role: "player", displayName: "Second", resumeToken: "", serverUrl, store: secondStore });
    connections.push(host, display, first, second);
    await waitUntil(() => Boolean(hostStore.getState().hostView && firstStore.getState().playerId && secondStore.getState().playerId), "Host, display, and players did not join");
    const firstId = firstStore.getState().playerId!;
    const secondId = secondStore.getState().playerId!;
    expect(firstId).not.toBe(secondId);

    async function synchronizedHostRevision() {
      await waitUntil(() => hostStore.getState().hostView?.session.revision === activeRoom.session.revision, "Host view is behind the room");
      return hostStore.getState().hostView!.session.revision;
    }
    async function hostCommand(command: "start" | "advance") {
      const expectedRevision = await synchronizedHostRevision();
      const ack = await host.send({ type: "host.command", data: { command, expectedRevision } });
      if (!ack.ok) throw new Error(ack.message ?? `Could not ${command} the game`);
    }
    async function answer(client: RoomConnection, questionId: string, value: string | string[] | boolean) {
      const ack = await client.send({ type: "player.answer", data: { questionId, answer: value } });
      if (!ack.ok) throw new Error(ack.message ?? "Answer was rejected");
    }
    async function waitForQuestion(id: string, phase: "open" | "revealed" | "closed") {
      await waitUntil(() => activeRoom.session.questionRun?.questionId === id && activeRoom.session.questionRun.phase === phase, `${id} did not reach ${phase}`);
    }

    await hostCommand("start");
    await waitForQuestion("judged", "open");
    await answer(first, "judged", "yes");
    await answer(second, "judged", "yes");
    await waitForQuestion("judged", "closed");
    await waitUntil(() => Object.values(hostStore.getState().hostView?.questionRun?.attempts ?? {}).some((attempt) => attempt.result === "pending"), "Host did not receive pending answers");
    await waitUntil(() => hostStore.getState().hostView?.questionRun?.phase === "closed" && hostStore.getState().hostView?.session.revision === activeRoom.session.revision, "Host view did not receive the closed question revision");
    for (const playerId of [firstId, secondId]) {
      const expectedRevision = await synchronizedHostRevision();
      const ack = await host.send({ type: "host.judgeAnswer", data: { playerId, questionId: "judged", correct: true, expectedRevision } });
      if (!ack.ok) throw new Error(ack.message ?? "Host verdict was rejected");
      await waitUntil(() => (hostStore.getState().hostView?.session.revision ?? -1) > (expectedRevision ?? -1), "Host view did not advance after judgement");
    }
    await waitForQuestion("judged", "revealed");

    await hostCommand("advance");
    await waitForQuestion("hinted", "open");
    const vote = await first.send({ type: "player.hintVote", data: { questionId: "hinted", hintIndex: 0 } });
    expect(vote.ok).toBe(true);
    const secondVote = await second.send({ type: "player.hintVote", data: { questionId: "hinted", hintIndex: 0 } });
    expect(secondVote.ok).toBe(true);
    await waitUntil(() => displayStore.getState().publicView?.question?.content.hints.length === 1, "Display did not receive the voted hint");
    const hintRevision = await synchronizedHostRevision();
    const revealHint = await host.send({ type: "host.revealHint", data: { questionId: "hinted", hintIndex: 1, expectedRevision: hintRevision } });
    expect(revealHint.ok).toBe(true);
    await waitUntil(() => displayStore.getState().publicView?.question?.content.hints.length === 2, "Host-forced hint did not reach the display");
    await answer(first, "hinted", true);
    await answer(second, "hinted", true);
    await waitForQuestion("hinted", "revealed");

    await hostCommand("advance");
    await waitForQuestion("multi", "open");
    await waitUntil(() => firstStore.getState().privateView?.optionOrder?.length === 3, "Shuffled option order was not delivered");
    expect(firstStore.getState().publicView?.question?.content.multiple).toBe(true);
    expect(firstStore.getState().privateView?.optionOrder?.[1]).toBe("pinned");
    await answer(first, "multi", ["a", "c"]);
    await answer(second, "multi", ["a", "c"]);
    await waitForQuestion("multi", "revealed");

    await hostCommand("advance");
    await waitForQuestion("turn-question", "open");
    expect(displayStore.getState().publicView?.question?.turn?.passTo).toEqual(["selected"]);
    const currentPlayerId = activeRoom.session.questionRun?.currentPlayerId;
    const passer = currentPlayerId === firstId ? first : second;
    const targetPlayerId = currentPlayerId === firstId ? secondId : firstId;
    const pass = await passer.send({ type: "player.pass", data: { questionId: "turn-question" } });
    expect(pass.ok).toBe(true);
    await waitUntil(() => activeRoom.session.questionRun?.awaitingHostPass === true, "Player pass was not handed to the host");
    const chooseNext = await host.send({ type: "host.chooseNextTurn", data: { questionId: "turn-question", targetPlayerId } });
    expect(chooseNext.ok).toBe(true);
    await waitUntil(() => activeRoom.session.questionRun?.currentPlayerId === targetPlayerId, "Selected pass did not change the turn");
    const targetClient = currentPlayerId === firstId ? second : first;
    await answer(targetClient, "turn-question", true);
    await waitForQuestion("turn-question", "revealed");
    await waitUntil(() => hostStore.getState().hostView?.questionRun?.questionId === "turn-question" && hostStore.getState().hostView?.questionRun?.phase === "revealed" && hostStore.getState().hostView?.session.revision === activeRoom.session.revision, "Host view did not receive the completed round-robin question");
    expect(activeRoom.session.players[firstId]).toBeDefined();
    expect(activeRoom.session.players[secondId]).toBeDefined();
    expect(activeRoom.session.kickedPlayerIds ?? []).not.toContain(firstId);
    expect(activeRoom.session.kickedPlayerIds ?? []).not.toContain(secondId);
    const preTiebreakTotals = [firstId, secondId].map((playerId) => activeRoom.session.ledger.filter((entry) => entry.playerId === playerId && !entry.voided).reduce((sum, entry) => sum + entry.points, 0));
    expect(preTiebreakTotals).toEqual([30, 30]);

    await hostCommand("advance");
    await waitUntil(() => activeRoom.session.phase === "ended" || activeRoom.session.questionRun?.questionId === "buzz-question", "Next question did not resolve");
    if (activeRoom.session.phase === "ended") throw new Error(`Game ended before tie-break: ${JSON.stringify({ rounds: activeRoom.session.quiz.rounds.map((round) => ({ id: round.id, segment: round.segment, tiebreak: round.tiebreak })), players: Object.keys(activeRoom.session.players), kickedPlayerIds: activeRoom.session.kickedPlayerIds, totals: [firstId, secondId].map((playerId) => activeRoom.session.ledger.filter((entry) => entry.playerId === playerId && !entry.voided).reduce((sum, entry) => sum + entry.points, 0)), tieBreakEligiblePlayerIds: activeRoom.session.tieBreakEligiblePlayerIds, tieBreakStalemate: activeRoom.session.tieBreakStalemate, currentQuestionRun: activeRoom.session.questionRun })}`);
    await waitUntil(() => activeRoom.session.questionRun?.isTiebreak === true, "Buzzer round was not marked as a tie-break");
    expect([firstId, secondId].map((playerId) => activeRoom.session.ledger.filter((entry) => entry.playerId === playerId && !entry.voided).reduce((sum, entry) => sum + entry.points, 0))).toEqual([30, 30]);
    await waitUntil(() => displayStore.getState().publicView?.question?.tiebreak === true, "Projector did not show the tie-break state");
    await waitUntil(() => firstStore.getState().privateView?.canBuzz === true, "First player did not receive buzzer eligibility");
    const firstBuzz = await first.send({ type: "player.buzz", data: { questionId: "buzz-question" } });
    expect(firstBuzz.ok).toBe(true);
    await waitUntil(() => activeRoom.session.questionRun?.segmentPhase === "buzzAnswering", `First buzzer did not receive the floor: ${JSON.stringify({ run: activeRoom.session.questionRun, players: activeRoom.session.players })}`);
    await answer(first, "buzz-question", false);
    await waitUntil(() => activeRoom.session.questionRun?.lockedOutPlayerIds?.includes(firstId) === true, "Wrong buzzer answer did not lock the player out");
    const secondBuzz = await second.send({ type: "player.buzz", data: { questionId: "buzz-question" } });
    expect(secondBuzz.ok).toBe(true);
    await waitUntil(() => activeRoom.session.questionRun?.segmentPhase === "buzzAnswering" && activeRoom.session.questionRun.currentPlayerId === secondId, "Second player did not take the buzzer floor");
    await answer(second, "buzz-question", true);
    await waitUntil(() => activeRoom.session.phase === "ended", "Correct buzzer answer did not end the tie-break");

    expect(activeRoom.session.winnerPlayerId).toBe(secondId);
    expect(activeRoom.session.ledger.filter((entry) => entry.playerId === firstId && !entry.voided).reduce((sum, entry) => sum + entry.points, 0)).toBe(30);
    expect(activeRoom.session.ledger.filter((entry) => entry.playerId === secondId && !entry.voided).reduce((sum, entry) => sum + entry.points, 0)).toBe(40);
    await waitUntil(() => displayStore.getState().publicView?.phase === "ended" && displayStore.getState().publicView?.winnerPlayerId === secondId, "Display did not receive the final tie-break result");
    expect(displayStore.getState().publicView).toMatchObject({ phase: "ended", winnerPlayerId: secondId });
    expect(displayStore.getState().hostView).toBeUndefined();
    expect(displayStore.getState().privateView).toBeUndefined();
  }, 30_000);
});
