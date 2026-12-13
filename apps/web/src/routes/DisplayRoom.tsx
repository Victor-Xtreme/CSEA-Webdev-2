import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useParams } from "react-router-dom";
import { secondsRemaining } from "../net/clock.js";
import { createRoomConnection } from "../net/socket.js";
import { useRoomStore } from "../net/store.js";
import { AnswerRevealHistory } from "./AnswerRevealHistory.js";

export function roomJoinUrl(origin: string, hostId: string, roomName: string) {
  return `${origin.replace(/\/$/, "")}/play/${encodeURIComponent(hostId)}/${encodeURIComponent(roomName)}`;
}

export function DisplayRoom() {
  const { hostId = "", roomName = "" } = useParams();
  const publicView = useRoomStore((state) => state.publicView);
  const clockOffsetMs = useRoomStore((state) => state.clockOffsetMs);
  const [qrCode, setQrCode] = useState("");
  const [now, setNow] = useState(Date.now());
  const joinUrl = roomJoinUrl(window.location.origin, hostId, roomName);
  const question = publicView?.question;
  const currentReveal = question && publicView?.revealedAnswers.find((reveal) => reveal.questionId === question.content.questionId);

  useEffect(() => {
    const connection = createRoomConnection({ hostId, roomName, role: "display", displayName: "Projector" });
    return () => connection.disconnect();
  }, [hostId, roomName]);

  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(joinUrl, {
      width: 260,
      margin: 1,
      color: { dark: "#171523", light: "#ffffff" },
    }).then((dataUrl) => { if (!cancelled) setQrCode(dataUrl); });
    return () => { cancelled = true; };
  }, [joinUrl]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const secondsLeft = question?.deadlineAt
    ? secondsRemaining(question.deadlineAt, now, clockOffsetMs)
    : null;

  return (
    <div className="projector-screen">
      <header className="projector-header"><span>QUIZROOM</span><span>ROOM {roomName}</span></header>
      {!publicView ? <section className="projector-center"><div className="projector-spinner" /><h1>Connecting to the room…</h1></section> : <>
        {publicView.phase === "lobby" && <section className="projector-lobby">
          <div><p className="projector-kicker">JOIN THE GAME</p><h1>Scan to play</h1><p className="projector-code">{roomName}</p><p className="projector-host-id">Host ID: {hostId}</p><p className="projector-url">{joinUrl}</p><p className="projector-count">{publicView.players.length} player{publicView.players.length === 1 ? "" : "s"} joined</p></div>
          {qrCode && <img className="projector-qr" src={qrCode} alt={`QR code to join room ${roomName}`} />}
        </section>}
        {publicView.phase === "running" && question && <section className="projector-game">
          <div className="projector-game-meta"><span>{publicView.round?.title}</span><span>QUESTION {question.index} / {question.total}</span>{question.tiebreak && <strong>TIE-BREAK</strong>}</div>
          <div className="projector-question-top"><p className="projector-kicker">{question.segment.toUpperCase()}</p>{secondsLeft !== null && <div className="projector-timer">{secondsLeft}<small>SECONDS</small></div>}</div>
          <h1>{question.content.prompt.text}</h1>
          {question.content.prompt.image && <ProjectorImage key={question.content.questionId} image={question.content.prompt.image} />}
          {question.content.options && <div className="projector-options">{question.content.options.map((option) => <div key={option.id}>{option.text}</div>)}</div>}
          {question.content.hints.length > 0 && <div className="projector-hints"><strong>HINTS</strong>{question.content.hints.map((hint) => <p key={hint.index}>{hint.text}</p>)}</div>}
          {question.hintProgress.total > 0 && <p className="projector-hint-votes">{question.hintProgress.votes}/{question.hintProgress.needed} votes for the next hint</p>}
          {currentReveal && <p className="projector-answer-reveal">Answer: <strong>{Array.isArray(currentReveal.answer) ? currentReveal.answer.join(", ") : String(currentReveal.answer)}</strong></p>}
          <div className="projector-progress"><span>{publicView.answeredCount} of {publicView.eligibleCount} answered</span><div>{publicView.players.map((player) => <span key={player.id} className={publicView.answeredPlayerIds.includes(player.id) ? "answered" : "not-answered"} title={player.displayName}>{player.displayName.slice(0, 1).toUpperCase()}</span>)}</div></div>
          {question.turn && <p className="projector-turn">{publicView.players.find((player) => player.id === question.turn?.playerId)?.displayName ?? "Player"} has the turn</p>}
          {question.buzz?.claimedBy && <p className="projector-turn">{publicView.players.find((player) => player.id === question.buzz?.claimedBy)?.displayName ?? "Player"} has the floor</p>}
          {publicView.leaderboardVisible && <ProjectorLeaderboard rows={publicView.leaderboard} />}
        </section>}
        {publicView.phase === "running" && !question && <section className="projector-center"><p className="projector-kicker">TIE-BREAK</p><h1>Waiting for the host’s decision</h1></section>}
        {publicView.phase === "ended" && <section className="projector-finale"><p className="projector-kicker">{publicView.leaderboardVisible ? "FINAL LEADERBOARD" : "QUIZ COMPLETE"}</p><h1>{publicView.leaderboardVisible && publicView.winnerPlayerId ? `${publicView.players.find((player) => player.id === publicView.winnerPlayerId)?.displayName ?? "A player"} wins!` : "That’s a wrap."}</h1>{publicView.leaderboardVisible && <ProjectorLeaderboard rows={publicView.leaderboard} final />}</section>}
        {publicView.phase === "paused" && <section className="projector-center"><h1>We’ll be right back</h1><p>The host has paused the game.</p></section>}
        <AnswerRevealHistory reveals={publicView.revealedAnswers} />
      </>}
      <footer className="projector-footer"><span>{publicView?.players.length ?? 0} PLAYERS</span><span>QUIZROOM LIVE</span></footer>
    </div>
  );
}

function ProjectorImage({ image }: { image: { url: string; description: string } }) {
  const [failed, setFailed] = useState(false);
  return failed
    ? <p className="projector-image-description"><span>IMAGE DESCRIPTION</span>{image.description}</p>
    : <img className="projector-image" src={image.url} alt={image.description} onError={() => setFailed(true)} />;
}

function ProjectorLeaderboard({ rows, final = false }: { rows: { playerId: string; displayName: string; points: number; rank: number }[]; final?: boolean }) {
  if (!rows.length) return null;
  return <aside className={`projector-leaderboard ${final ? "final" : ""}`}><h2>{final ? "FINAL SCORES" : "LEADERBOARD"}</h2><ol>{rows.slice(0, final ? 10 : 5).map((row) => <li key={row.playerId}><span>{row.rank}. {row.displayName}</span><strong>{row.points}</strong></li>)}</ol></aside>;
}
