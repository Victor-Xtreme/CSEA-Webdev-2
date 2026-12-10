import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { loadHostToken } from "../net/reconnect.js";
import { createRoomConnection, type RoomConnection } from "../net/socket.js";
import { useRoomStore } from "../net/store.js";

export function HostRoom() {
  const { code = "" } = useParams();
  const roomCode = code.toUpperCase();
  const navigate = useNavigate();
  const hostToken = loadHostToken();
  const [connection, setConnection] = useState<RoomConnection>();
  const [actionError, setActionError] = useState("");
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

  if (!hostToken) return <section className="page-shell panel empty-state"><h1>Host key not found</h1><p>Return to host studio and open a room from your quiz library.</p><Link className="button button-primary" to="/host">Open host studio</Link></section>;

  const view = hostView?.public;
  const controls = hostView?.controls;
  const joinUrl = `${window.location.origin}/play/${roomCode}`;
  return (
    <section className="page-shell room-page">
      <div className="room-heading">
        <div><p className="eyebrow">HOST CONTROL ROOM</p><h1>Room <span className="room-code">{roomCode}</span></h1><p className="lede">Share the code or link so players can join.</p></div>
        <button className="button button-secondary" onClick={() => void navigator.clipboard?.writeText(joinUrl)}>Copy join link</button>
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
            </div> : view.phase === "lobby" ? <div className="host-question-card"><h2>Waiting for players</h2><p className="muted">The game begins when you start the first question.</p></div> : <div className="host-question-card"><h2>Game complete</h2></div>}
            <div className="host-actions">
              {controls?.canStart && <button className="button button-primary" disabled={view.players.length === 0} onClick={() => void command("start")}>Start game</button>}
              {controls?.canAdvance && <button className="button button-primary" onClick={() => void command("advance")}>Next question</button>}
              {view.phase === "running" && <button className="button button-secondary" onClick={() => void command("end")}>End game</button>}
            </div>
          </>}
        </section>
        <aside className="panel room-roster">
          <div className="roster-heading"><h2>Players</h2><span>{view?.players.length ?? 0}</span></div>
          <ol>{view?.players.map((player) => <li key={player.id}>
            <span className={`presence ${player.connected ? "online" : "offline"}`} />
            <span>{player.displayName}</span>
            <small>{player.connected ? "Here" : "Reconnecting"}</small>
          </li>)}</ol>
          {view && view.leaderboard.length > 0 && <>
            <h2 className="roster-subheading">Leaderboard</h2>
            <ol className="leaderboard-list">{view.leaderboard.map((row) => <li key={row.playerId}><span>{row.rank}. {row.displayName}</span><strong>{row.points}</strong></li>)}</ol>
          </>}
        </aside>
      </div>
      <p className="back-link"><button className="text-button" onClick={() => navigate("/host")}>← Back to quiz library</button></p>
    </section>
  );
}
