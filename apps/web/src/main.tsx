import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import { Landing } from "./routes/Landing.js";
import { HostDashboard } from "./routes/HostDashboard.js";
import { HostRoom } from "./routes/HostRoom.js";
import { JoinRoom } from "./routes/JoinRoom.js";
import { PlayerRoom } from "./routes/PlayerRoom.js";
import { DisplayRoom } from "./routes/DisplayRoom.js";
import { SpectatorRoom } from "./routes/SpectatorRoom.js";
import { AdminDashboard } from "./routes/AdminDashboard.js";
import { HostHistory } from "./routes/HostHistory.js";
import "./styles.css";

function App() {
  const location = useLocation();
  const projectorMode = location.pathname.startsWith("/display/");
  return (
    <>
      {!projectorMode && <header className="site-header">
        <Link className="brand" to="/">QUIZROOM</Link>
        <nav aria-label="Main navigation">
          <Link to="/host">Host</Link>
          <Link to="/play">Join a game</Link>
          <Link to="/admin">Admin</Link>
        </nav>
      </header>}
      <main className={projectorMode ? "app-main app-main-display" : "app-main"}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/host/:hostId/:roomName" element={<HostRoom />} />
          <Route path="/host/*" element={<HostDashboard />} />
          <Route path="/history" element={<HostHistory />} />
          <Route path="/history/:id" element={<HostHistory />} />
          <Route path="/play" element={<JoinRoom />} />
          <Route path="/play/:hostId/:roomName" element={<PlayerRoom />} />
          <Route path="/display/:hostId/:roomName" element={<DisplayRoom />} />
          <Route path="/watch/:hostId/:roomName" element={<SpectatorRoom />} />
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="*" element={<Landing />} />
        </Routes>
      </main>
    </>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter><App /></BrowserRouter>
  </React.StrictMode>,
);
