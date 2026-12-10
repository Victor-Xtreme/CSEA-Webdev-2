import { useState } from "react";
import { useNavigate } from "react-router-dom";

export function JoinRoom() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  function join(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const roomCode = code.trim().toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(roomCode)) {
      setError("Enter the six-character room code from your host.");
      return;
    }
    if (!name.trim()) {
      setError("Add a name so your host can see you in the room.");
      return;
    }
    navigate(`/play/${roomCode}?name=${encodeURIComponent(name.trim())}`);
  }

  return (
    <section className="page-shell join-page">
      <p className="eyebrow">PLAYER LOBBY</p><h1>Join the room.</h1>
      <p className="lede">Enter the code on the host’s screen and choose a name for the leaderboard.</p>
      <form className="join-form panel" onSubmit={join}>
        <label>Room code<input autoComplete="off" autoCapitalize="characters" maxLength={6} value={code} onChange={(event) => setCode(event.currentTarget.value.toUpperCase())} placeholder="ABC234" /></label>
        <label>Your name<input autoComplete="nickname" maxLength={40} value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder="Quiz champion" /></label>
        {error && <p role="alert" className="validation-error">{error}</p>}
        <button className="button button-primary" type="submit">Join game</button>
      </form>
    </section>
  );
}
