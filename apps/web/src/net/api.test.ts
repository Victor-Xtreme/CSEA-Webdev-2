import { afterEach, describe, expect, it, vi } from "vitest";
import { hostApi } from "./api.js";

afterEach(() => vi.unstubAllGlobals());

describe("host API client", () => {
  it("sends bearer authentication and saved quiz ids when creating a room", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toContain("/api/rooms");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer host-secret");
      expect(JSON.parse(String(init?.body))).toEqual({ quizId: "quiz-1" });
      return new Response(JSON.stringify({ roomCode: "ABC234", sessionId: "session-1" }), { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(hostApi.createRoom("host-secret", "quiz-1")).resolves.toMatchObject({ roomCode: "ABC234" });
  });

  it("keeps server validation errors and HTTP status in ApiError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "invalid_quiz" }), { status: 400 })));
    await expect(hostApi.createHost()).rejects.toMatchObject({
      name: "ApiError",
      status: 400,
      code: "invalid_quiz",
      message: "invalid_quiz",
    });
  });
});
