import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { createRoomConnection } from "../net/socket.js";
import { useRoomStore } from "../net/store.js";
import { AnswerRevealHistory } from "./AnswerRevealHistory.js";

export function SpectatorRoom() {
  const { hostId = "", roomName = "" } = useParams();
  const view = useRoomStore((state) => state.publicView);
  const currentReveal = view?.question && view.revealedAnswers.find((reveal) => reveal.questionId === view.question?.content.questionId);
  useEffect(() => {
    const connection = createRoomConnection({ hostId, roomName, role: "spectator", displayName: "Spectator" });
    return () => connection.disconnect();
  }, [hostId, roomName]);

  return <section className="page-shell spectator-page">
    <p className="eyebrow">SPECTATING · ROOM {roomName}</p>
    {!view ? <h1>Connecting to the room…</h1> : <>
      {view.question && <section className="panel spectator-question"><p className="eyebrow">{view.round?.title} · {view.question.segment}</p><h1>{view.question.content.prompt.text}</h1>
        {view.question.content.prompt.image && <img src={view.question.content.prompt.image.url} alt={view.question.content.prompt.image.description} />}
        {currentReveal && <p>Answer: <strong>{Array.isArray(currentReveal.answer) ? currentReveal.answer.join(", ") : String(currentReveal.answer)}</strong></p>}
        <p>{view.answeredCount} of {view.eligibleCount} answered</p>
        {view.question.hintProgress.total > 0 && <p>{view.question.hintProgress.votes}/{view.question.hintProgress.needed} votes for the next hint</p>}
      </section>}
      <AnswerRevealHistory reveals={view.revealedAnswers} />
      {view.leaderboardVisible && <section className="panel spectator-scores"><h2>{view.phase === "ended" ? "Final leaderboard" : "Leaderboard"}</h2>{view.leaderboard.map((row) => <p key={row.playerId}><span>{row.rank}. {row.displayName}</span><strong>{row.points}</strong></p>)}</section>}
    </>}
  </section>;
}
