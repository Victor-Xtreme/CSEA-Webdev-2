import { afterEach, describe, expect, it, vi } from "vitest";
import { hostApi } from "./api.js";

afterEach(() => vi.unstubAllGlobals());

describe("host API client", () => {
  it("sends the host ID and room name when creating a room", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toContain("/api/rooms");
      expect(new Headers(init?.headers).get("x-host-id")).toBe("host-one");
      expect(new Headers(init?.headers).get("x-room-route")).toBe("aG9zdC1vbmU.ZmluYWw");
      expect(JSON.parse(String(init?.body))).toEqual({ quizId: "quiz-1", roomName: "final" });
      return new Response(JSON.stringify({ hostId: "host-one", roomName: "final", sessionId: "session-1" }), { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(hostApi.createRoom("host-one", "quiz-1", "final")).resolves.toMatchObject({ roomName: "final" });
  });

  it("keeps server validation errors and HTTP status in ApiError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "invalid_quiz" }), { status: 400 })));
    await expect(hostApi.createHost("host-one")).rejects.toMatchObject({
      name: "ApiError",
      status: 400,
      code: "invalid_quiz",
      message: "invalid_quiz",
    });
  });
});
