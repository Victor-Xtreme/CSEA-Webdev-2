import { useCallback, useEffect, useState } from "react";

interface AdminOverview {
  generatedAt: string;
  counts: {
    hosts: number;
    savedQuizzes: number;
    sessions: number;
    roomProcesses: number;
    playingRooms: number;
    players: number;
    connectedPlayers: number;
    sockets: number;
  };
  activeQuizzes: { title: string; activeRoomCount: number }[];
  activeRooms: {
    sessionId: string;
    roomCode: string;
    quizTitle: string;
    phase: string;
    createdAt: number;
    startedAt: number | null;
    playerCount: number;
    connectedPlayerCount: number;
    roundTitle: string | null;
    questionPrompt: string | null;
    questionIndex: number | null;
    questionCount: number | null;
  }[];
  recentSessions: {
    id: string;
    roomCode: string;
    title: string;
    displayStatus: string;
    startedAt: string | null;
    endedAt: string | null;
    createdAt: string;
  }[];
}

const API_BASE = import.meta.env.VITE_SERVER_URL ?? "";

export function AdminDashboard() {
  const [overview, setOverview] = useState<AdminOverview>();
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch(`${API_BASE}/api/admin/overview`);
      if (!response.ok) throw new Error(`Could not load admin overview (${response.status}).`);
      setOverview(await response.json() as AdminOverview);
      setError("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load admin overview.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => void refresh(), 10_000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  return (
    <section className="page-shell admin-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">DEVELOPMENT OPERATIONS</p>
          <h1>Admin overview</h1>
          <p className="lede">Live room activity and recent session status.</p>
        </div>
        <button className="button button-secondary" disabled={refreshing} onClick={() => void refresh()}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {error && <p className="validation-error" role="alert">{error}</p>}
      {overview && <>
        <p className="admin-refresh-note">Updated {new Date(overview.generatedAt).toLocaleTimeString()} · refreshes every 10 seconds</p>
        <div className="admin-stats-grid">
          <Stat label="Room processes" value={overview.counts.roomProcesses} />
          <Stat label="Rooms playing" value={overview.counts.playingRooms} />
          <Stat label="Connected players" value={`${overview.counts.connectedPlayers} / ${overview.counts.players}`} />
          <Stat label="Connected sockets" value={overview.counts.sockets} />
          <Stat label="Saved quizzes" value={overview.counts.savedQuizzes} />
          <Stat label="Hosts" value={overview.counts.hosts} />
          <Stat label="Recorded sessions" value={overview.counts.sessions} />
        </div>

        <section className="panel admin-section">
          <h2>Active quizzes</h2>
          {overview.activeQuizzes.length ? <ul className="admin-quiz-list">
            {overview.activeQuizzes.map((quiz) => <li key={quiz.title}>
              <strong>{quiz.title}</strong>
              <span>{quiz.activeRoomCount} room{quiz.activeRoomCount === 1 ? "" : "s"}</span>
            </li>)}
          </ul> : <p className="muted">No quizzes are running in a room right now.</p>}
        </section>

        <section className="panel admin-section">
          <h2>Room processes</h2>
          <p className="editor-help">Ended rooms remain available for 5 minutes for final results, then are removed. The server retains up to 100 ended rooms at a time.</p>
          {overview.activeRooms.length ? <div className="admin-table-wrap"><table className="admin-table">
            <thead><tr><th>Room</th><th>Quiz / question</th><th>State</th><th>Players</th><th>Since</th></tr></thead>
            <tbody>{overview.activeRooms.map((room) => <tr key={room.sessionId}>
              <td><strong>{room.roomCode}</strong></td>
              <td>
                <strong>{room.quizTitle}</strong>
                <small>{room.roundTitle ? `${room.roundTitle}${room.questionIndex ? ` · Q${room.questionIndex}/${room.questionCount}` : ""}` : "Waiting for game"}{room.questionPrompt ? ` · ${room.questionPrompt}` : ""}</small>
              </td>
              <td><span className={`admin-status admin-status-${room.phase}`}>{room.phase}</span></td>
              <td>{room.connectedPlayerCount} / {room.playerCount}</td>
              <td>{new Date(room.startedAt ?? room.createdAt).toLocaleString()}</td>
            </tr>)}</tbody>
          </table></div> : <p className="muted">No room processes are currently in memory.</p>}
        </section>

        <section className="panel admin-section">
          <h2>Recent sessions</h2>
          {overview.recentSessions.length ? <div className="admin-table-wrap"><table className="admin-table">
            <thead><tr><th>Room</th><th>Quiz</th><th>Status</th><th>Started</th><th>Ended</th></tr></thead>
            <tbody>{overview.recentSessions.map((session) => <tr key={session.id}>
              <td>{session.roomCode}</td>
              <td>{session.title}</td>
              <td><span className={`admin-status admin-status-${session.displayStatus}`}>{session.displayStatus}</span></td>
              <td>{session.startedAt ? new Date(session.startedAt).toLocaleString() : "—"}</td>
              <td>{session.endedAt ? new Date(session.endedAt).toLocaleString() : "—"}</td>
            </tr>)}</tbody>
          </table></div> : <p className="muted">No sessions have been recorded yet.</p>}
          <p className="editor-help">“Interrupted” means the session was unfinished but no longer has a live room in memory.</p>
        </section>
      </>}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return <div className="panel admin-stat"><span>{label}</span><strong>{value}</strong></div>;
}
