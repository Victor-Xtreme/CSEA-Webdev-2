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

  async function createHost() {
    const response = await server!.app.inject({ method: "POST", url: "/api/hosts" });
    expect(response.statusCode).toBe(201);
    return response.json() as { hostId: string; hostToken: string };
  }

  it("keeps quiz CRUD private to its host and exports saved quizzes", async () => {
    server = createApplication();
    const owner = await createHost();
    const stranger = await createHost();
    const auth = { authorization: `Bearer ${owner.hostToken}` };
    const created = await server.app.inject({ method: "POST", url: "/api/quizzes", headers: auth, payload: quiz });
    expect(created.statusCode).toBe(201);
    const quizId = created.json().id as string;

    expect((await server.app.inject({ method: "GET", url: "/api/quizzes", headers: auth })).json()).toHaveLength(1);
    expect((await server.app.inject({ method: "GET", url: "/api/quizzes", headers: { authorization: `Bearer ${stranger.hostToken}` } })).json()).toHaveLength(0);
    expect((await server.app.inject({ method: "GET", url: `/api/quizzes/${quizId}`, headers: { authorization: `Bearer ${stranger.hostToken}` } })).statusCode).toBe(404);
    expect((await server.app.inject({ method: "GET", url: `/api/quizzes/${quizId}/export`, headers: auth })).json()).toMatchObject({ title: quiz.title });

    const updated = { ...quiz, title: "Updated quiz" };
    expect((await server.app.inject({ method: "PUT", url: `/api/quizzes/${quizId}`, headers: auth, payload: updated })).json()).toMatchObject({ title: updated.title });
    expect((await server.app.inject({ method: "DELETE", url: `/api/quizzes/${quizId}`, headers: auth })).statusCode).toBe(204);
    expect((await server.app.inject({ method: "GET", url: `/api/quizzes/${quizId}`, headers: auth })).statusCode).toBe(404);
  });

  it("imports quizzes and persists room/session metadata", async () => {
    server = createApplication();
    const host = await createHost();
    const auth = { authorization: `Bearer ${host.hostToken}` };
    const imported = await server.app.inject({ method: "POST", url: "/api/quizzes/import", headers: auth, payload: { source: JSON.stringify(quiz) } });
    expect(imported.statusCode).toBe(201);
    const quizId = imported.json().id as string;
    const createdRoom = await server.app.inject({ method: "POST", url: "/api/rooms", headers: auth, payload: { quizId } });
    expect(createdRoom.statusCode).toBe(201);
    const { roomCode, sessionId } = createdRoom.json() as { roomCode: string; sessionId: string };
    expect((await server.app.inject({ method: "GET", url: `/api/rooms/${roomCode}` })).json()).toMatchObject({ exists: true, joinable: true, roomCode });
    expect((await server.app.inject({ method: "GET", url: "/api/sessions", headers: auth })).json()).toHaveLength(1);
    expect((await server.app.inject({ method: "GET", url: `/api/sessions/${sessionId}`, headers: auth })).json()).toMatchObject({ id: sessionId, quizId, hostId: host.hostId });
    expect((await server.app.inject({ method: "GET", url: "/api/sessions" })).statusCode).toBe(401);
  });

  it("requires authentication and rejects invalid quiz definitions", async () => {
    server = createApplication();
    expect((await server.app.inject({ method: "GET", url: "/api/quizzes" })).statusCode).toBe(401);
    const host = await createHost();
    const response = await server.app.inject({ method: "POST", url: "/api/quizzes", headers: { authorization: `Bearer ${host.hostToken}` }, payload: { title: "bad" } });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: "invalid_quiz" });
  });
});
