import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { loadHostToken } from "../net/reconnect.js";
import { createRoomConnection, type MessageAck, type RoomConnection } from "../net/socket.js";
import type { ClientMessage } from "@quizroom/schema";
import { useRoomStore } from "../net/store.js";

export function HostRoom() {
  const { code = "" } = useParams();
  const roomCode = code.toUpperCase();
  const navigate = useNavigate();
  const hostToken = loadHostToken();
  const [connection, setConnection] = useState<RoomConnection>();
  const [actionError, setActionError] = useState("");
  const [copyNotice, setCopyNotice] = useState("");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>();
  const hostView = useRoomStore((state) => state.hostView);
  const error = useRoomStore((state) => state.error);
  const status = useRoomStore((state) => state.status);

  useEffect(() => {
    if (!hostToken || !roomCode) return;
    const roomConnection = createRoomConnection({ roomCode, role: "host", hostToken });
    setConnection(roomConnection);
    return () => roomConnection.disconnect();
  }, [hostToken, roomCode]);

  async function command(commandName: "start" | "advance" | "end") {
    if (!connection || !hostView) return;
    setActionError("");
    try {
      const ack = await connection.send({
        type: "host.command",
        data: { command: commandName, expectedRevision: hostView.session.revision },
      });
      if (!ack.ok) setActionError(ack.message ?? "Host action was rejected");
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : "Could not send host action");
    }
  }

  async function send(message: ClientMessage) {
    if (!connection) return;
    setActionError("");
    try {
      const ack: MessageAck = await connection.send(message);
      if (!ack.ok) setActionError(ack.message ?? "Host action was rejected");
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : "Could not send host action");
    }
  }

  async function copyText(value: string, label: string) {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else throw new Error("Clipboard API unavailable");
    } catch {
      try {
        const field = document.createElement("textarea");
        field.value = value;
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.append(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw new Error("Clipboard fallback failed");
      } catch {
        setCopyNotice("Could not copy. Select and copy the room code manually.");
        return;
      }
    }
    setCopyNotice(`${label} copied`);
  }

  if (!hostToken) return <section className="page-shell panel empty-state"><h1>Host key not found</h1><p>Return to host studio and open a room from your quiz library.</p><Link className="button button-primary" to="/host">Open host studio</Link></section>;

  const view = hostView?.public;
  const controls = hostView?.controls;
  const selectedPlayer = hostView?.players.find((player) => player.id === selectedPlayerId);
  const selectedAnswers = hostView?.answerHistory.filter((entry) => entry.playerId === selectedPlayerId) ?? [];
  const selectedLedger = hostView?.ledger.filter((entry) => entry.playerId === selectedPlayerId) ?? [];
  const joinUrl = `${window.location.origin}/play/${roomCode}`;
  return (
    <section className="page-shell room-page">
      <div className="room-heading host-room-heading">
        <p className="eyebrow">HOST CONTROL ROOM</p>
        <div className="room-share-group">
          <h1 className="room-code">{roomCode}</h1>
          <div className="room-share-actions">
            <button className="button button-secondary" onClick={() => void copyText(roomCode, "Room code")}>Copy room code</button>
            <button className="button button-secondary" onClick={() => void copyText(joinUrl, "Quiz link")}>Copy quiz link</button>
          </div>
        </div>
        <p className="lede">Share the code or link so players can join.</p>
        {copyNotice && <p className="copy-notice" role="status">{copyNotice}</p>}
      </div>
      <p className={`connection-status status-${status}`}><span className="live-dot" />{status === "connected" ? "Connected" : status === "reconnecting" ? "Reconnecting…" : status}</p>
      {(actionError || error) && <p className="validation-error" role="alert">{actionError || error}</p>}
      <div className="host-room-grid">
        <section className="panel room-primary">
          {!view ? <div className="loading-state">Connecting to room…</div> : <>
            <div className="room-stats">
              <div><span>Players</span><strong>{view.players.length}</strong></div>
              <div><span>Answered</span><strong>{view.answeredCount}<small> / {view.eligibleCount}</small></strong></div>
              <div><span>Room status</span><strong className="capitalize">{view.phase}</strong></div>
            </div>
            {view.round && <p className="round-caption">{view.round.title} · Round {view.round.index} of {view.round.total}</p>}
            {view.question ? <div className="host-question-card">
              <p className="eyebrow">QUESTION {view.question.index} OF {view.question.total} · {view.question.segment}</p>
              <h2>{view.question.content.prompt.text}</h2>
              {view.question.phase === "revealed" && view.revealedAnswer !== undefined && <p className="answer-reveal">Answer: {Array.isArray(view.revealedAnswer) ? view.revealedAnswer.join(", ") : String(view.revealedAnswer)}</p>}
              {view.question.turn && <p className="round-caption">Turn: {view.players.find((player) => player.id === view.question?.turn?.playerId)?.displayName ?? "Player"} · {view.question.turn.passCount} passes</p>}
              {view.question.buzz && <p className="round-caption">{view.question.buzz.claimedBy ? `Answering: ${view.players.find((player) => player.id === view.question?.buzz?.claimedBy)?.displayName ?? "Player"}` : `Buzz queue: ${hostView?.questionRun?.buzzQueue.map((id) => view.players.find((player) => player.id === id)?.displayName ?? "Player").join(", ") || "open"}`}</p>}
              {view.question.hintProgress.total > view.question.content.hints.length && <button className="button button-secondary" onClick={() => void send({ type: "host.revealHint", data: { questionId: view.question!.content.questionId, hintIndex: view.question!.content.hints.length, expectedRevision: hostView?.session.revision } })}>Reveal next hint</button>}
            </div> : hostView?.session.tieBreakStalemate
              ? <div className="host-question-card"><h2>Tie-break needs a decision</h2><p className="muted">Choose a winner below or end the game without one.</p></div>
              : view.phase === "lobby"
                ? <div className="host-question-card"><h2>Waiting for players</h2><p className="muted">The game begins when you start the first question.</p></div>
                : <div className="host-question-card"><h2>Game complete</h2></div>}
            <div className="host-actions">
              {controls?.canStart && <button className="button button-primary" disabled={view.players.length === 0} onClick={() => void command("start")}>Start game</button>}
              {controls?.canAdvance && <button className="button button-primary" onClick={() => void command("advance")}>Next question</button>}
              {view.phase === "running" && <button className="button button-secondary" onClick={() => void command("end")}>End game</button>}
            </div>
            {hostView?.session.tieBreakStalemate && <section className="tie-resolution"><h2>Tie-break decision</h2><p className="muted">No eligible player won the tie-break. Select a winner or end the game without one.</p>
              {hostView.session.tieBreakEligiblePlayerIds.map((id) => <button className="button button-secondary" key={id} onClick={() => void send({ type: "host.resolveTiebreak", data: { winnerPlayerId: id, expectedRevision: hostView.session.revision } })}>{view.players.find((player) => player.id === id)?.displayName ?? "Player"}</button>)}
              <button className="text-button danger" onClick={() => void send({ type: "host.resolveTiebreak", data: { expectedRevision: hostView.session.revision } })}>End without a winner</button>
            </section>}
            {hostView?.questionRun && Object.keys(hostView.questionRun.attempts).length > 0 && <section className="judging-queue">
              <h2>Answers <span>{Object.keys(hostView.questionRun.attempts).length}</span></h2>
              {Object.values(hostView.questionRun.attempts).map((attempt) => <article key={attempt.playerId} className="judge-card">
                <div><strong>{view.players.find((player) => player.id === attempt.playerId)?.displayName ?? "Player"}</strong><p>{formatAnswer(attempt.answer)}</p><small>{attempt.result} · {Math.round(attempt.elapsedMs)} ms</small></div>
                <div className="judge-actions">
                  <button className="text-button" onClick={() => void send({ type: "host.judgeAnswer", data: { playerId: attempt.playerId, questionId: hostView.questionRun!.questionId, correct: true, expectedRevision: hostView.session.revision } })}>Mark correct</button>
                  <button className="text-button danger" onClick={() => void send({ type: "host.judgeAnswer", data: { playerId: attempt.playerId, questionId: hostView.questionRun!.questionId, correct: false, expectedRevision: hostView.session.revision } })}>Mark incorrect</button>
                </div>
              </article>)}
            </section>}
          </>}
        </section>
        <aside className="panel room-roster">
          <div className="roster-heading"><h2>Players</h2><span>{view?.players.length ?? 0}</span></div>
          <ol>{view?.players.map((player) => <li key={player.id}>
            <span className={`presence ${player.connected ? "online" : "offline"}`} />
            <button className="player-name-link" onClick={() => setSelectedPlayerId(player.id)} aria-label={`View ${player.displayName}'s answers and score ledger`}>{player.displayName}</button>
            <small>{player.connected ? "Here" : "Reconnecting"}</small>
          </li>)}</ol>
          {view && view.leaderboard.length > 0 && <>
            <h2 className="roster-subheading">Leaderboard</h2>
            <ol className="leaderboard-list">{view.leaderboard.map((row) => <li key={row.playerId}><span>{row.rank}. {row.displayName}</span><strong>{row.points}</strong></li>)}</ol>
          </>}
          {selectedPlayer && <section className="player-detail">
            <div className="player-detail-heading"><h2>{selectedPlayer.displayName}</h2><button className="text-button" onClick={() => setSelectedPlayerId(undefined)}>Close</button></div>
            <h3>Answers</h3>
            {selectedAnswers.length ? <ol className="player-answer-history">{selectedAnswers.map((entry) => <li key={`${entry.roundId}:${entry.questionId}:${entry.submittedAt}`}>
              <strong>{entry.roundTitle} · {entry.questionPrompt}</strong>
              <span>Answer: {formatAnswer(entry.answer)}</span>
              <small className={`answer-status answer-status-${entry.result}`}>{entry.result}{entry.points !== undefined ? ` · ${entry.points} points` : " · awaiting verdict"}</small>
            </li>)}</ol> : <p className="muted">This player has not submitted an answer yet.</p>}
            <h3>Score ledger</h3>
            {selectedLedger.length ? <ol className="player-ledger">{selectedLedger.map((entry) => <li key={entry.id} className={entry.voided ? "ledger-voided" : ""}>
              <span>{entry.kind}{entry.questionId ? ` · ${selectedAnswers.find((answerEntry) => answerEntry.questionId === entry.questionId)?.questionPrompt ?? entry.questionId}` : ""}{entry.reason ? ` · ${entry.reason}` : ""}{entry.voided ? " · voided" : ""}</span>
              <strong>{entry.points > 0 ? "+" : ""}{entry.points}</strong>
            </li>)}</ol> : <p className="muted">No score entries yet.</p>}
          </section>}
        </aside>
      </div>
      <p className="back-link"><button className="text-button" onClick={() => navigate("/host")}>← Back to quiz library</button></p>
    </section>
  );
}

function formatAnswer(answer: string | string[] | boolean | number) {
  return Array.isArray(answer) ? answer.join(", ") : String(answer);
}
