import { describe, expect, it } from "vitest";
import { projectHost, projectPrivate, projectPublic } from "../project.js";
import { reduce } from "../reduce.js";
import { resolveQuiz, type Session } from "@quizroom/schema";

function quizFor(policy: "immediate" | "endOfRound" | "endOfQuiz" | "never") {
  return resolveQuiz({
    schemaVersion: 1,
    title: "Reveal policy test",
    defaults: { scoring: { correct: 10, incorrect: 0, noAnswer: 0, speed: { mode: "none" } } },
    rounds: [{
      id: "round-1",
      title: "Round one",
      segment: "everyone",
      closeWhenAllAnswered: true,
      revealAnswers: policy,
      questions: [
        { id: "q1", type: "trueFalse", prompt: { text: "First?" }, correct: false },
        { id: "q2", type: "trueFalse", prompt: { text: "Second?" }, correct: true },
      ],
    }],
  });
}

function makeSession(policy: "immediate" | "endOfRound" | "endOfQuiz" | "never"): Session {
  let session: Session = {
    id: "session-1", roomCode: "ABC234", hostId: "test-host", roomName: "test-room", phase: "lobby", quiz: quizFor(policy), players: {},
    currentRoundIndex: -1, currentQuestionIndex: -1, questionRun: null, ledger: [],
    createdAt: 0, startedAt: null, finishedAt: null, revision: 0,
  };
  session = reduce(session, { type: "player.join", playerId: "p1", displayName: "One" }, 1, () => 0).session;
  session = reduce(session, { type: "player.join", playerId: "p2", displayName: "Two" }, 2, () => 0).session;
  return session;
}

function run(session: Session, command: Parameters<typeof reduce>[1], now: number): Session {
  return reduce(session, command, now, () => 0).session;
}

function answerBoth(session: Session, questionId: string, answer: boolean, now: number) {
  session = run(session, { type: "answer.submit", playerId: "p1", questionId, answer }, now);
  return run(session, { type: "answer.submit", playerId: "p2", questionId, answer }, now + 1);
}

describe("round answer reveal policies", () => {
  it("reveals each answer immediately and retains host answer history and ledger", () => {
    let session = run(makeSession("immediate"), { type: "game.start" }, 10);
    session = answerBoth(session, "q1", false, 20);

    expect(projectPublic(session).revealedAnswers.map((entry) => entry.questionId)).toEqual(["q1"]);
    expect(projectHost(session).answerHistory).toMatchObject([
      { playerId: "p1", questionId: "q1", questionPrompt: "First?", answer: false, result: "correct", points: 10 },
      { playerId: "p2", questionId: "q1", answer: false, result: "correct", points: 10 },
    ]);
    expect(projectHost(session).ledger.filter((entry) => entry.questionId === "q1")).toHaveLength(2);
  });

  it("releases every question from a round when its final question closes", () => {
    let session = run(makeSession("endOfRound"), { type: "game.start" }, 10);
    session = answerBoth(session, "q1", false, 20);
    expect(projectPublic(session).revealedAnswers).toHaveLength(0);
    session = run(session, { type: "question.next" }, 30);
    session = answerBoth(session, "q2", true, 40);
    expect(projectPublic(session).revealedAnswers.map((entry) => entry.questionId)).toEqual(["q1", "q2"]);
  });

  it("releases end-of-quiz answers when the quiz is ended", () => {
    let session = run(makeSession("endOfQuiz"), { type: "game.start" }, 10);
    session = answerBoth(session, "q1", false, 20);
    expect(projectPublic(session).revealedAnswers).toHaveLength(0);
    session = run(session, { type: "question.next" }, 30);
    session = answerBoth(session, "q2", true, 40);
    expect(projectPublic(session).revealedAnswers).toHaveLength(0);
    session = run(session, { type: "question.next" }, 50);
    expect(session.phase).toBe("ended");
    expect(projectPublic(session).revealedAnswers.map((entry) => entry.questionId)).toEqual(["q1", "q2"]);
  });

  it("never releases answers configured as hidden", () => {
    let session = run(makeSession("never"), { type: "game.start" }, 10);
    session = answerBoth(session, "q1", false, 20);
    session = run(session, { type: "question.next" }, 30);
    session = answerBoth(session, "q2", true, 40);
    session = run(session, { type: "game.end" }, 50);
    expect(projectPublic(session).revealedAnswers).toHaveLength(0);
    expect(projectPrivate(session, "p1").result).toBeNull();
  });
});

describe("buzzer grading when the host ends the quiz", () => {
  it("keeps the accepted answer's verdict and ledger entry when the host ends immediately afterward", () => {
    const quiz = resolveQuiz({
      schemaVersion: 1,
      title: "Buzzer grading",
      defaults: { scoring: { correct: 15, incorrect: -5, noAnswer: 0, speed: { mode: "none" } } },
      rounds: [{
        id: "buzzer-round", title: "Buzzer", segment: "buzzer",
        buzz: { answerWindowSec: 10, lockoutAfterWrong: true },
        questions: [{ id: "buzzer-question", type: "trueFalse", prompt: { text: "Ready?" }, correct: true }],
      }],
    });
    let session: Session = {
      id: "session-1", roomCode: "ABC234", hostId: "test-host", roomName: "test-room", phase: "lobby", quiz, players: {},
      currentRoundIndex: -1, currentQuestionIndex: -1, questionRun: null, ledger: [],
      createdAt: 0, startedAt: null, finishedAt: null, revision: 0,
    };
    session = run(session, { type: "player.join", playerId: "p1", displayName: "One" }, 1);
    session = run(session, { type: "player.join", playerId: "p2", displayName: "Two" }, 2);
    session = run(session, { type: "game.start" }, 10);
    session = run(session, { type: "buzz", playerId: "p1", questionId: "buzzer-question" }, 20);
    const claimDeadline = session.questionRun!.buzzClaimDeadlineAt!;
    session = run(session, { type: "timer.fired", timerId: "session-1:buzzer-question:buzzClaim", purpose: "buzzClaim" }, claimDeadline);
    session = run(session, { type: "answer.submit", playerId: "p1", questionId: "buzzer-question", answer: true }, claimDeadline + 1);
    const beforeEnd = projectHost(session);
    expect(beforeEnd.answerHistory[0]).toMatchObject({ playerId: "p1", result: "correct", points: 15 });
    expect(beforeEnd.ledger.some((entry) => entry.playerId === "p1" && entry.questionId === "buzzer-question" && entry.points === 15)).toBe(true);

    session = run(session, { type: "game.end" }, claimDeadline + 2);
    expect(session.phase).toBe("ended");
    expect(projectHost(session).ledger.some((entry) => entry.playerId === "p1" && entry.questionId === "buzzer-question" && entry.points === 15)).toBe(true);
  });

  it("keeps a host-judged buzzer answer gradeable after the host ends the quiz", () => {
    const quiz = resolveQuiz({
      schemaVersion: 1,
      title: "Host judged buzzer",
      rounds: [{
        id: "buzzer-round", title: "Buzzer", segment: "buzzer",
        buzz: { answerWindowSec: 10, lockoutAfterWrong: true },
        questions: [{ id: "buzzer-question", type: "text", prompt: { text: "Say the word" }, accepted: ["yes"], judge: "host" }],
      }],
    });
    let session: Session = {
    id: "session-1", roomCode: "ABC234", hostId: "test-host", roomName: "test-room", phase: "lobby", quiz, players: {},
      currentRoundIndex: -1, currentQuestionIndex: -1, questionRun: null, ledger: [],
      createdAt: 0, startedAt: null, finishedAt: null, revision: 0,
    };
    session = run(session, { type: "player.join", playerId: "p1", displayName: "One" }, 1);
    session = run(session, { type: "player.join", playerId: "p2", displayName: "Two" }, 2);
    session = run(session, { type: "game.start" }, 10);
    session = run(session, { type: "buzz", playerId: "p1", questionId: "buzzer-question" }, 20);
    const claimDeadline = session.questionRun!.buzzClaimDeadlineAt!;
    session = run(session, { type: "timer.fired", timerId: "session-1:buzzer-question:buzzClaim", purpose: "buzzClaim" }, claimDeadline);
    session = run(session, { type: "answer.submit", playerId: "p1", questionId: "buzzer-question", answer: "yes" }, claimDeadline + 1);
    expect(session.questionRun?.attempts.p1?.result).toBe("pending");
    session = run(session, { type: "game.end" }, claimDeadline + 2);
    expect(session.questionRun?.segmentPhase).toBe("judging");
    session = run(session, { type: "judge.decide", playerId: "p1", questionId: "buzzer-question", correct: true }, claimDeadline + 3);
    expect(session.ledger.some((entry) => entry.playerId === "p1" && entry.questionId === "buzzer-question" && entry.points === 10)).toBe(true);
    expect(projectHost(session).answerHistory[0]).toMatchObject({ result: "correct", points: 10 });
  });
});
