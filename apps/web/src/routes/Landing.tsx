import { Link } from "react-router-dom";

export function Landing({ mode = "home" }: { mode?: "home" | "host" | "play" | "display" }) {
  const title = mode === "host" ? "Bring your quiz to life." : mode === "play" ? "Your next answer is one tap away." : "Ready to join the game?";
  const description = mode === "display"
    ? "The room display will appear here when the live client is connected."
    : mode === "home" ? "Enter a room code to play with everyone, or host a quiz of your own."
      : "Host a live quiz, join from your phone, and follow every score as it happens.";

  return (
    <section className="landing">
      <p className="eyebrow">LIVE QUIZZES · SHARED MOMENTS</p>
      <h1>{title}</h1>
      <p className="lede">{description}</p>
      <div className="landing-actions">
        <Link className="button button-primary" to="/play">Join a game</Link>
        <Link className="button button-secondary" to="/host">Host a game</Link>
      </div>
      <div className="landing-note"><span className="live-dot" /> Players can join with a room code from their host.</div>
    </section>
  );
}
