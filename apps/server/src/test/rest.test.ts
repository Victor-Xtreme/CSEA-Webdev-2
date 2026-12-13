import { afterEach, describe, expect, it } from "vitest";
import { createApplication, type QuizroomServer } from "../main.js";

const quiz = {
  schemaVersion: 1,
  title: "REST quiz",
  rounds: [{
    id: "round-1",
    title: "Round one",
    segment: "everyone",
    questions: [{ id: "question-1", type: "trueFalse", prompt: { text: "Ready?" }, correct: true }],
  }],
};

describe("REST persistence routes", () => {
  let server: QuizroomServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  async function createHost(hostId: string) {
    const response = await server!.app.inject({ method: "POST", url: "/api/hosts", payload: { hostId } });
    expect(response.statusCode).toBe(200);
    return response.json() as { hostId: string };
  }

  it("scopes quiz storage by the supplied host ID and exports saved quizzes", async () => {
    server = createApplication();
    const owner = await createHost("host-one");
    const stranger = await createHost("host-two");
    const auth = { "x-host-id": owner.hostId };
    const created = await server.app.inject({ method: "POST", url: "/api/quizzes", headers: auth, payload: quiz });
    expect(created.statusCode).toBe(201);
    const quizId = created.json().id as string;

    expect((await server.app.inject({ method: "GET", url: "/api/quizzes", headers: auth })).json()).toHaveLength(1);
    expect((await server.app.inject({ method: "GET", url: "/api/quizzes", headers: { "x-host-id": stranger.hostId } })).json()).toHaveLength(0);
    expect((await server.app.inject({ method: "GET", url: `/api/quizzes/${quizId}`, headers: { "x-host-id": stranger.hostId } })).statusCode).toBe(404);
    expect((await server.app.inject({ method: "GET", url: `/api/quizzes/${quizId}/export`, headers: auth })).json()).toMatchObject({ title: quiz.title });

    const updated = { ...quiz, title: "Updated quiz" };
    expect((await server.app.inject({ method: "PUT", url: `/api/quizzes/${quizId}`, headers: auth, payload: updated })).json()).toMatchObject({ title: updated.title });
    expect((await server.app.inject({ method: "DELETE", url: `/api/quizzes/${quizId}`, headers: auth })).statusCode).toBe(204);
    expect((await server.app.inject({ method: "GET", url: `/api/quizzes/${quizId}`, headers: auth })).statusCode).toBe(404);
  });

  it("imports quizzes and persists room/session metadata", async () => {
    server = createApplication();
    const host = await createHost("history-host");
    const auth = { "x-host-id": host.hostId };
    const imported = await server.app.inject({ method: "POST", url: "/api/quizzes/import", headers: auth, payload: { source: JSON.stringify(quiz) } });
    expect(imported.statusCode).toBe(201);
    const quizId = imported.json().id as string;
    const createdRoom = await server.app.inject({ method: "POST", url: "/api/rooms", headers: auth, payload: { quizId, roomName: "rest-room" } });
    expect(createdRoom.statusCode).toBe(201);
    const { roomName, sessionId } = createdRoom.json() as { roomName: string; sessionId: string };
    expect((await server.app.inject({ method: "GET", url: `/api/hosts/${host.hostId}/rooms/${roomName}` })).json()).toMatchObject({ exists: true, joinable: true, roomName });
    expect((await server.app.inject({ method: "GET", url: "/api/sessions", headers: auth })).json()).toHaveLength(1);
    expect((await server.app.inject({ method: "GET", url: `/api/sessions/${sessionId}`, headers: auth })).json()).toMatchObject({ id: sessionId, quizId, hostId: host.hostId });
    expect((await server.app.inject({ method: "GET", url: "/api/sessions" })).statusCode).toBe(400);
  });

  it("requires a host ID and rejects invalid quiz definitions", async () => {
    server = createApplication();
    expect((await server.app.inject({ method: "GET", url: "/api/quizzes" })).statusCode).toBe(400);
    const host = await createHost("invalid-quiz-host");
    const response = await server.app.inject({ method: "POST", url: "/api/quizzes", headers: { "x-host-id": host.hostId }, payload: { title: "bad" } });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: "invalid_quiz" });
  });
});
