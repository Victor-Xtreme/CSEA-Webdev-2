import { describe, expect, it } from "vitest";
import { roomJoinUrl } from "./DisplayRoom.js";

describe("projector join link", () => {
  it("builds a join link from the host ID and room name", () => {
    expect(roomJoinUrl("https://quiz.example/", "alex-quizzes", "final round")).toBe("https://quiz.example/play/alex-quizzes/final%20round");
  });
});
