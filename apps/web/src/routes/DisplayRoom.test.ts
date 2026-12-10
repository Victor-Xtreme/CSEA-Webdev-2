import { describe, expect, it } from "vitest";
import { roomJoinUrl } from "./DisplayRoom.js";

describe("projector join link", () => {
  it("normalizes the base URL and room code", () => {
    expect(roomJoinUrl("https://quiz.example/", "abc234")).toBe("https://quiz.example/play/ABC234");
  });
});
