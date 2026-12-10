import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { ClientMessage } from "@quizroom/schema";
import { secondsRemaining } from "../net/clock.js";
import { createRoomConnection, type RoomConnection } from "../net/socket.js";
import { useRoomStore } from "../net/store.js";

export function PlayerRoom() {
  const { code = "" } = useParams();
  const [searchParams] = useSearchParams();
  const roomCode = code.toUpperCase();
  const [connection, setConnection] = useState<RoomConnection>();
  const publicView = useRoomStore((state) => state.publicView);
  const privateView = useRoomStore((state) => state.privateView);
  const revealView = useRoomStore((state) => state.revealView);
  const status = useRoomStore((state) => state.status);
  const error = useRoomStore((state) => state.error);
  const clockOffsetMs = useRoomStore((state) => state.clockOffsetMs);
  const [now, setNow] = useState(Date.now());
  const [answer, setAnswer] = useState<string | number | boolean | string[]>("");
  const [submitting, setSubmitting] = useState(false);
  const [answerError, setAnswerError] = useState("");
  const displayName = searchParams.get("name") ?? "";
  const question = publicView?.question;

  useEffect(() => {
    if (!displayName || !roomCode) return;
    const roomConnection = createRoomConnection({ roomCode, role: "player", displayName });
    setConnection(roomConnection);
    return () => roomConnection.disconnect();
  }, [displayName, roomCode]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setAnswer("");
    setSubmitting(false);
    setAnswerError("");
  }, [question?.content.questionId]);

  const secondsLeft = useMemo(() => {
    if (!question?.deadlineAt) return null;
    return secondsRemaining(question.deadlineAt, now, clockOffsetMs);
  }, [question?.deadlineAt, now, clockOffsetMs]);

  async function send(message: ClientMessage) {
    if (!connection) return;
    setSubmitting(true);
    setAnswerError("");
    try {
      const ack = await connection.send(message);
      if (!ack.ok) setAnswerError(ack.message ?? "Your action was not accepted");
    } catch (failure) {
      setAnswerError(failure instanceof Error ? failure.message : "Could not send your answer");
    } finally { setSubmitting(false); }
  }

  function submitAnswer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question || answer === "") return;
    void send({ type: "player.answer", data: { questionId: question.content.questionId, answer } });
  }

  if (!displayName) return <JoinName roomCode={roomCode} />;
  return (
    <section className="page-shell player-page">
      <div className="player-topline"><Link to="/">QUIZROOM</Link><span className={`connection-status status-${status}`}><span className="live-dot" />{status === "connected" ? "Connected" : status === "reconnecting" ? "Reconnecting…" : status}</span></div>
      {error && <p className="validation-error" role="alert">{error}</p>}
      {!publicView ? <div className="player-wait panel"><p className="eyebrow">ROOM {roomCode}</p><h1>Finding your room…</h1><p className="muted">You’ll appear in the host’s lobby once connected.</p></div> : <>
        {publicView.phase === "lobby" && <div className="player-wait panel">
          <p className="eyebrow">ROOM {roomCode}</p><h1>You’re in, {displayName}.</h1>
          <p className="lede">Your host will start the quiz soon. Stay on this page to see the first question.</p>
          <p className="lobby-count">{publicView.players.length} player{publicView.players.length === 1 ? "" : "s"} in the room</p>
        </div>}
        {publicView.phase === "running" && question && <div className="player-question panel">
          <div className="question-meta"><span>{publicView.round?.title}</span><span>Question {question.index} / {question.total}</span></div>
          <div className="question-timer" aria-label={secondsLeft === null ? "Timer" : `${secondsLeft} seconds remaining`}>{secondsLeft ?? "—"}<small>{secondsLeft === 1 ? "second" : "seconds"}</small></div>
          <p className="eyebrow">{question.segment.toUpperCase()}</p>
          <h1>{question.content.prompt.text}</h1>
          {question.content.prompt.image && <img className="question-image" src={question.content.prompt.image.url} alt={question.content.prompt.image.description} onError={(event) => { event.currentTarget.hidden = true; }} />}
          {!privateView?.submitted && <form className="answer-form" onSubmit={submitAnswer}>
            <AnswerInput question={question} value={answer} onChange={setAnswer} disabled={!privateView?.canAnswer || submitting} />
            {privateView?.canAnswer && <button className="button button-primary answer-submit" type="submit" disabled={submitting || answer === ""}>{submitting ? "Sending…" : "Lock in answer"}</button>}
          </form>}
          {privateView?.submitted && <div className="answer-waiting"><span className="live-dot" /> Answer locked in. You’re on the leaderboard.</div>}
          {answerError && <p className="validation-error" role="alert">{answerError}</p>}
          {revealView && revealView.questionId === question.content.questionId && <div className="answer-reveal player-reveal"><p>The answer is <strong>{Array.isArray(revealView.answer) ? revealView.answer.join(", ") : String(revealView.answer)}</strong></p>{privateView?.points !== null && privateView?.points !== undefined && <p>You scored <strong>{privateView.points} points</strong>.</p>}</div>}
        </div>}
        {publicView.phase === "running" && !question && <div className="player-wait panel"><h1>Get ready</h1><p>Your next question is coming up.</p></div>}
        {publicView.phase === "ended" && <div className="player-wait panel"><p className="eyebrow">FINAL LEADERBOARD</p><h1>Game over</h1><Leaderboard rows={publicView.leaderboard} /></div>}
        {publicView.phase === "paused" && <div className="player-wait panel"><h1>Quick pause</h1><p>The host will resume the game shortly.</p></div>}
        <Leaderboard rows={publicView.leaderboard} compact />
      </>}
    </section>
  );
}

function JoinName({ roomCode }: { roomCode: string }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = name.trim();
    if (!displayName || displayName.length > 40) { setError("Use a name between 1 and 40 characters."); return; }
    const next = new URLSearchParams(searchParams);
    next.set("name", displayName);
    setSearchParams(next);
  }
  return <section className="page-shell join-page"><p className="eyebrow">ROOM {roomCode}</p><h1>What should we call you?</h1><form className="join-form panel" onSubmit={submit}><label>Your name<input autoFocus maxLength={40} value={name} onChange={(event) => setName(event.currentTarget.value)} /></label>{error && <p role="alert" className="validation-error">{error}</p>}<button className="button button-primary">Join room</button></form></section>;
}

function AnswerInput({ question, value, onChange, disabled }: {
  question: NonNullable<NonNullable<ReturnType<typeof useRoomStore.getState>["publicView"]>["question"]>;
  value: string | number | boolean | string[];
  onChange(value: string | number | boolean | string[]): void;
  disabled: boolean;
}) {
  const content = question.content;
  if (content.type === "trueFalse") return <div className="answer-options two-options">
    <button type="button" className={`answer-choice ${value === true ? "chosen" : ""}`} disabled={disabled} onClick={() => onChange(true)}>True</button>
    <button type="button" className={`answer-choice ${value === false ? "chosen" : ""}`} disabled={disabled} onClick={() => onChange(false)}>False</button>
  </div>;
  if (content.type === "mcq") {
    const order = useRoomStore.getState().privateView?.optionOrder ?? content.options?.map((option) => option.id) ?? [];
    const options = new Map((content.options ?? []).map((option) => [option.id, option]));
    return <div className="answer-options">{order.map((id) => {
      const option = options.get(id);
      if (!option) return null;
      return <button key={id} type="button" className={`answer-choice ${value === id ? "chosen" : ""}`} disabled={disabled} onClick={() => onChange(id)}>{option.text}</button>;
    })}</div>;
  }
  if (content.type === "numeric") return <label className="answer-entry">Your answer<input type="number" step="any" value={typeof value === "number" ? value : ""} onChange={(event) => onChange(event.currentTarget.value === "" ? "" : Number(event.currentTarget.value))} disabled={disabled} /></label>;
  return <label className="answer-entry">Your answer<input type="text" value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.currentTarget.value)} disabled={disabled} autoComplete="off" /></label>;
}

function Leaderboard({ rows, compact = false }: { rows: { playerId: string; displayName: string; points: number; rank: number }[]; compact?: boolean }) {
  if (!rows.length) return null;
  return <section className={`leaderboard-panel panel ${compact ? "compact" : ""}`}><h2>Leaderboard</h2><ol>{rows.slice(0, compact ? 5 : undefined).map((row) => <li key={row.playerId}><span>{row.rank}. {row.displayName}</span><strong>{row.points}</strong></li>)}</ol></section>;
}
