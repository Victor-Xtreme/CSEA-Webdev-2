import { afterEach, describe, expect, it } from "vitest";
import { createApplication, type QuizroomServer } from "../main.js";

describe("HTTP application", () => {
  let server: QuizroomServer | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it("serves the health check", async () => {
    server = createApplication();
    const response = await server.app.inject({
      method: "GET",
      url: "/healthz",
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok" });
  });

  it("rejects invalid quiz definitions", async () => {
    server = createApplication();
    const response = await server.app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: { "x-host-id": "invalid-quiz-test" },
      payload: { roomName: "invalid", quiz: { schemaVersion: 1, title: "Missing rounds", rounds: [] } },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: "invalid_quiz" });
  });

  it("creates a host-scoped room from a host ID and room name", async () => {
    server = createApplication();
    const response = await server.app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: { "x-host-id": "induction-host" },
      payload: {
        roomName: "test-room",
        quiz: {
          schemaVersion: 1,
          title: "Test quiz",
          rounds: [
          {
            id: "round-1",
            title: "Round one",
            segment: "everyone",
            questions: [
              {
                id: "question-1",
                type: "trueFalse",
                prompt: { text: "Is this a test?" },
                correct: true,
              },
            ],
          },
          ],
        },
      },
    });
    const body = response.json() as { hostId: string; roomName: string; sessionId: string };

    expect(response.statusCode).toBe(201);
    expect(body).toMatchObject({ hostId: "induction-host", roomName: "test-room" });
    expect(server.rooms.getForHostAndName(body.hostId, body.roomName)?.session.id).toBe(body.sessionId);
  });
});
