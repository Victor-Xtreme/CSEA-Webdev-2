import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { HostSessionDetail, HostSessionSummary } from "../net/api.js";
import { hostApi } from "../net/api.js";
import { loadHostId } from "../net/reconnect.js";

function answerText(answer: string | string[] | boolean | number, question?: { type: string; options?: Array<{ id: string; text: string }> }) {
  if (question?.type === "mcq") {
    const ids = Array.isArray(answer) ? answer : [answer];
    return ids.map((id) => question.options?.find((option) => option.id === id)?.text ?? String(id)).join(", ");
  }
  if (typeof answer === "boolean") return answer ? "True" : "False";
  return Array.isArray(answer) ? answer.join(", ") : String(answer);
}

export function HostHistory() {
  const { id } = useParams();
  const [hostId] = useState(loadHostId);
  const [sessions, setSessions] = useState<HostSessionSummary[]>([]);
  const [detail, setDetail] = useState<HostSessionDetail>();
  const [error, setError] = useState("");

  useEffect(() => {
    if (!hostId) return;
    let cancelled = false;
    void (async () => {
      try {
        if (id) {
          const result = await hostApi.getSession(hostId, id);
          if (!cancelled) setDetail(result);
        } else {
          const result = await hostApi.listSessions(hostId);
          if (!cancelled) setSessions(result);
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load quiz history");
      }
    })();
    return () => { cancelled = true; };
  }, [id, hostId]);

  const questionStats = useMemo(() => {
    if (!detail) return [];
    return detail.quizSnapshot.rounds.flatMap((round) => round.questions.map((question) => {
      const attempts = detail.attempts.filter((attempt) => attempt.questionId === question.id);
      const graded = attempts.filter((attempt) => attempt.result !== "pending");
      const optionDistribution = question.type === "mcq"
        ? question.options.map((option) => ({
          label: option.text,
          count: attempts.filter((attempt) => {
            const answerIds = Array.isArray(attempt.answer)
              ? attempt.answer.filter((value): value is string => typeof value === "string")
              : typeof attempt.answer === "string" ? [attempt.answer] : [];
            return answerIds.includes(option.id);
          }).length,
        }))
        : [];
      return {
        roundTitle: round.title,
        question,
        attempts,
        percentCorrect: graded.length ? Math.round(graded.filter((attempt) => attempt.result === "correct").length / graded.length * 100) : null,
        averageMs: attempts.length ? Math.round(attempts.reduce((sum, attempt) => sum + attempt.elapsedMs, 0) / attempts.length) : null,
        optionDistribution,
      };
    }));
  }, [detail]);

  const playerStats = useMemo(() => detail?.players.map((player) => {
    const attempts = detail.attempts.filter((attempt) => attempt.playerId === player.playerId);
    const graded = attempts.filter((attempt) => attempt.result !== "pending");
    return {
      ...player,
      answerCount: attempts.length,
      correctPercent: graded.length ? Math.round(graded.filter((attempt) => attempt.result === "correct").length / graded.length * 100) : null,
      averageMs: attempts.length ? Math.round(attempts.reduce((sum, attempt) => sum + attempt.elapsedMs, 0) / attempts.length) : null,
    };
  }) ?? [], [detail]);

  if (!hostId) return <section className="page-shell panel"><h1>Host ID not found</h1><p>Open the host studio on this device and enter your host ID to view its saved sessions.</p><Link to="/host">Open host studio</Link></section>;
  if (error) return <section className="page-shell panel"><h1>Quiz history</h1><p role="alert">{error}</p><Link to="/history">Back to history</Link></section>;
  if (id && !detail) return <section className="page-shell"><p>Loading session…</p></section>;

  if (detail) return <section className="page-shell">
    <p className="back-link"><Link to="/history">← All sessions</Link></p>
    <div className="page-heading"><div><p className="eyebrow">SESSION HISTORY</p><h1>{detail.quizSnapshot.title}</h1><p className="lede">Room {detail.roomName} · {detail.status} · {detail.endedAt ? new Date(detail.endedAt).toLocaleString() : "Not finished"}</p></div></div>
    <section className="panel"><h2>Player results</h2>{playerStats.length ? <div className="table-wrap"><table><thead><tr><th>Player</th><th>Rank</th><th>Score</th><th>Correct</th><th>Answers</th><th>Avg. response</th></tr></thead><tbody>{[...playerStats].sort((a, b) => (a.finalRank ?? Infinity) - (b.finalRank ?? Infinity)).map((player) => <tr key={player.playerId}><th scope="row">{player.name}</th><td>{player.finalRank ? `#${player.finalRank}` : "—"}</td><td>{player.finalScore}</td><td>{player.correctPercent === null ? "—" : `${player.correctPercent}%`}</td><td>{player.answerCount}</td><td>{player.averageMs === null ? "—" : `${(player.averageMs / 1000).toFixed(1)} sec`}</td></tr>)}</tbody></table></div> : <p className="muted">No player results were recorded.</p>}</section>
    <section className="panel"><h2>Question results</h2>{questionStats.map(({ roundTitle, question, attempts, percentCorrect, averageMs, optionDistribution }) => <article key={question.id} className="history-question">
      <h3>{roundTitle} · {question.prompt.text}</h3>
      <p>{percentCorrect === null ? "No graded answers" : `${percentCorrect}% correct`} · {averageMs === null ? "No response times" : `average ${ (averageMs / 1000).toFixed(1) } sec`} · {attempts.length} answers</p>
      {optionDistribution.length > 0 && <ul>{optionDistribution.map((option) => <li key={option.label}>{option.label}: {option.count}</li>)}</ul>}
      {attempts.length > 0 && <details><summary>View answers</summary><ul>{attempts.map((attempt, index) => <li key={`${attempt.playerId}-${attempt.submittedAt}-${index}`}>{detail.players.find((player) => player.playerId === attempt.playerId)?.name ?? "Player"}: {answerText(attempt.answer, question)} · {attempt.result}{attempt.points === undefined ? "" : ` · ${attempt.points} pts`} · {(attempt.elapsedMs / 1000).toFixed(1)} sec{attempt.passDepth ? ` · passed ${attempt.passDepth} time(s)` : ""}</li>)}</ul></details>}
    </article>)}</section>
    <section className="panel"><h2>Score ledger</h2>{detail.ledger.length ? <details><summary>View score changes</summary><ol>{[...detail.ledger].sort((a, b) => a.createdAt - b.createdAt).map((entry) => {
      const questionTitle = entry.questionId
        ? detail.quizSnapshot.rounds.flatMap((round) => round.questions).find((question) => question.id === entry.questionId)?.prompt.text
        : undefined;
      return <li key={entry.id}>{detail.players.find((player) => player.playerId === entry.playerId)?.name ?? "Player"}: {entry.points > 0 ? "+" : ""}{entry.points} pts{questionTitle ? ` · ${questionTitle}` : " · score adjustment"}{entry.reason ? ` · ${entry.reason}` : ""}{entry.voided ? " · voided" : ""}</li>;
    })}</ol></details> : <p className="muted">No score changes were recorded.</p>}</section>
    <p className="back-link"><Link to="/host">← Host studio</Link></p>
  </section>;

  return <section className="page-shell">
    <div className="page-heading"><div><p className="eyebrow">HOST STUDIO</p><h1>Quiz history</h1><p className="lede">Review completed games, player scores, and answer statistics.</p></div></div>
    {sessions.length ? <div className="panel"><ul className="history-session-list">{sessions.map((session) => <li key={session.id}><Link to={`/history/${session.id}`}><strong>{session.quizSnapshot.title}</strong><span>Room {session.roomName} · {session.status} · {session.endedAt ? new Date(session.endedAt).toLocaleDateString() : "In progress"}</span></Link></li>)}</ul></div> : <div className="panel"><p>No sessions have been recorded yet.</p><p className="muted">Finished games will appear here with their results.</p></div>}
    <p className="back-link"><Link to="/host">← Host studio</Link></p>
  </section>;
}
