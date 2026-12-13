import { useState } from "react";
import type { ClientMessage, HostView } from "@quizroom/schema";

interface HostPlayerRosterProps {
  hostView?: HostView;
  onSend(message: ClientMessage): Promise<void>;
}

export function HostPlayerRoster({ hostView, onSend }: HostPlayerRosterProps) {
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>();
  const [kickConfirmationId, setKickConfirmationId] = useState<string>();
  const [adjustmentPoints, setAdjustmentPoints] = useState("");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  const view = hostView?.public;
  const selectedPlayer = hostView?.players.find(({ id }) => id === selectedPlayerId);
  const answers = hostView?.answerHistory.filter(({ playerId }) => playerId === selectedPlayerId) ?? [];
  const ledger = hostView?.ledger.filter(({ playerId }) => playerId === selectedPlayerId) ?? [];

  return (
    <aside className="panel room-roster">
      <div className="roster-heading">
        <h2>Players</h2>
        <span>{view?.players.length ?? 0}</span>
      </div>
      <ol>
        {hostView?.players.map((player) => (
          <li key={player.id}>
            <span className={`presence ${player.connected ? "online" : "offline"}`} />
            <button
              className="player-name-link"
              onClick={() => setSelectedPlayerId(player.id)}
              aria-label={`View ${player.displayName}'s answers and score ledger`}
            >
              {player.displayName}
            </button>
            <small>{player.kicked ? "Removed" : player.connected ? "Here" : "Reconnecting"}</small>
            {player.kicked ? null : kickConfirmationId === player.id ? (
              <span className="kick-confirmation">
                <button
                  className="text-button danger"
                  onClick={() => {
                    setKickConfirmationId(undefined);
                    void onSend({
                      type: "host.kickPlayer",
                      data: { playerId: player.id, reason: "Removed by host" },
                    });
                  }}
                >
                  Confirm
                </button>
                <button className="text-button" onClick={() => setKickConfirmationId(undefined)}>
                  Cancel
                </button>
              </span>
            ) : (
              <button
                className="text-button danger kick-button"
                onClick={() => setKickConfirmationId(player.id)}
                aria-label={`Remove ${player.displayName}`}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ol>

      {hostView && hostView.leaderboard.length > 0 && (
        <>
          <h2 className="roster-subheading">Leaderboard</h2>
          <ol className="leaderboard-list">
            {hostView.leaderboard.map((row) => (
              <li key={row.playerId}>
                <span>{row.rank}. {row.displayName}</span>
                <strong>{row.points}</strong>
              </li>
            ))}
          </ol>
        </>
      )}

      {selectedPlayer && (
        <section className="player-detail">
          <div className="player-detail-heading">
            <h2>{selectedPlayer.displayName}</h2>
            <button className="text-button" onClick={() => setSelectedPlayerId(undefined)}>Close</button>
          </div>
          <h3>Answers</h3>
          {answers.length ? (
            <ol className="player-answer-history">
              {answers.map((entry) => (
                <li key={`${entry.roundId}:${entry.questionId}:${entry.submittedAt}`}>
                  <strong>{entry.roundTitle} · {entry.questionPrompt}</strong>
                  <span>Answer: {formatAnswer(entry.answer)}</span>
                  <small className={`answer-status answer-status-${entry.result}`}>
                    {entry.result}{entry.points !== undefined ? ` · ${entry.points} points` : " · awaiting verdict"}
                  </small>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">This player has not submitted an answer yet.</p>
          )}
          <h3>Score ledger</h3>
          {ledger.length ? (
            <ol className="player-ledger">
              {ledger.map((entry) => {
                const question = answers.find((answer) => answer.questionId === entry.questionId);
                const label = entry.questionId
                  ? question?.questionPrompt ?? entry.questionId
                  : undefined;
                return (
                  <li key={entry.id} className={entry.voided ? "ledger-voided" : ""}>
                    <span>
                      {entry.kind}{label ? ` · ${label}` : ""}{entry.reason ? ` · ${entry.reason}` : ""}{entry.voided ? " · voided" : ""}
                    </span>
                    <strong>{entry.points > 0 ? "+" : ""}{entry.points}</strong>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="muted">No score entries yet.</p>
          )}
          <h3>Adjust score</h3>
          <form className="score-adjustment-form" onSubmit={(event) => {
            event.preventDefault();
            const points = Number(adjustmentPoints);
            const reason = adjustmentReason.trim();
            if (!adjustmentPoints || !Number.isFinite(points) || !reason) return;
            void onSend({ type: "host.adjustScore", data: { playerId: selectedPlayer.id, points, reason } });
            setAdjustmentPoints("");
            setAdjustmentReason("");
          }}>
            <label>Points<input type="number" step="any" value={adjustmentPoints} onChange={(event) => setAdjustmentPoints(event.currentTarget.value)} required /></label>
            <label>Reason<input type="text" maxLength={200} value={adjustmentReason} onChange={(event) => setAdjustmentReason(event.currentTarget.value)} required /></label>
            <button className="button button-secondary" type="submit" disabled={!adjustmentPoints || !adjustmentReason.trim()}>Apply adjustment</button>
          </form>
        </section>
      )}
    </aside>
  );
}

function formatAnswer(answer: string | string[] | boolean | number) {
  return Array.isArray(answer) ? answer.join(", ") : String(answer);
}
