import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { Landing } from "./routes/Landing.js";
import { HostDashboard } from "./routes/HostDashboard.js";
import "./styles.css";

function App() {
  return (
    <BrowserRouter>
      <header className="site-header">
        <Link className="brand" to="/">QUIZROOM</Link>
        <nav aria-label="Main navigation">
          <Link to="/host">Host</Link>
          <Link to="/play">Join a game</Link>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/host/*" element={<HostDashboard />} />
          <Route path="/play/*" element={<Landing mode="play" />} />
          <Route path="/display/:code" element={<Landing mode="display" />} />
          <Route path="*" element={<Landing />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
