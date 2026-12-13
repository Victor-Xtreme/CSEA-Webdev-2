import { useState } from "react";
import { useNavigate } from "react-router-dom";

export function JoinRoom() {
  const navigate = useNavigate();
  const [hostId, setHostId] = useState("");
  const [roomName, setRoomName] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  function join(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = hostId.trim();
    const joinedRoomName = roomName.trim();
    if (!id || id.length > 100 || !joinedRoomName || joinedRoomName.length > 64) {
      setError("Enter the host ID and room name shown by your host.");
      return;
    }
    if (!name.trim()) {
      setError("Add a name so your host can see you in the room.");
      return;
    }
    navigate(`/play/${encodeURIComponent(id)}/${encodeURIComponent(joinedRoomName)}?name=${encodeURIComponent(name.trim())}`);
  }

  return (
    <section className="page-shell join-page">
      <p className="eyebrow">PLAYER LOBBY</p><h1>Join the room.</h1>
      <p className="lede">Enter the host ID and room name, then choose your leaderboard name.</p>
      <form className="join-form panel" onSubmit={join}>
        <label>Host ID<input autoComplete="off" maxLength={100} value={hostId} onChange={(event) => setHostId(event.currentTarget.value)} placeholder="alex-quizzes" /></label>
        <label>Room name<input autoComplete="off" maxLength={64} value={roomName} onChange={(event) => setRoomName(event.currentTarget.value)} placeholder="final-round" /></label>
        <label>Your name<input autoComplete="nickname" maxLength={40} value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder="Quiz champion" /></label>
        {error && <p role="alert" className="validation-error">{error}</p>}
        <button className="button button-primary" type="submit">Join game</button>
      </form>
    </section>
  );
}
