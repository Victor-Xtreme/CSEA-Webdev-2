import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { validateQuiz, type Quiz } from "@quizroom/schema";
import { hostApi, type QuizRecord, type QuizSummary } from "../net/api.js";
import { loadHostId, saveHostId } from "../net/reconnect.js";
import { QuizBuilder } from "./QuizBuilder.js";

export function starterQuiz(): Quiz {
  return {
    schemaVersion: 1,
    title: "My first quiz",
    showLeaderboard: true,
    defaults: {
      timeLimitSec: 20,
      scoring: { correct: 10, incorrect: 0, noAnswer: 0, speed: { mode: "none" } },
    },
    rounds: [{
      id: "round-1",
      title: "Warm up",
      segment: "everyone",
      closeWhenAllAnswered: true,
      questions: [{
        id: "question-1",
        type: "trueFalse",
        prompt: { text: "Ready to play?" },
        correct: true,
      }],
    }],
  };
}

type QuizDraftResult = { quiz?: Quiz; errors?: string[]; valid: boolean };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canBuildQuiz(value: unknown): value is Quiz {
  if (!isRecord(value) || typeof value.title !== "string" || !Array.isArray(value.rounds)) return false;
  return value.rounds.every((round) => {
    if (!isRecord(round) || typeof round.id !== "string" || typeof round.title !== "string" || !Array.isArray(round.questions)) return false;
    if (round.segment === "buzzer" && !isRecord(round.buzz)) return false;
    if (round.segment === "roundRobin" && !isRecord(round.turn)) return false;
    if (!["everyone", "buzzer", "roundRobin"].includes(String(round.segment))) return false;
    return round.questions.every((question) => {
      if (!isRecord(question) || typeof question.id !== "string" || !isRecord(question.prompt) || typeof question.prompt.text !== "string") return false;
      switch (question.type) {
        case "trueFalse": return typeof question.correct === "boolean";
        case "numeric": return typeof question.correct === "number" || question.correct === "";
        case "text": return Array.isArray(question.accepted);
        case "mcq": return Array.isArray(question.options) && question.options.every((option) => isRecord(option) && typeof option.id === "string" && typeof option.text === "string") && Array.isArray(question.correct);
        default: return false;
      }
    });
  });
}

export function parseQuizDraft(draft: string): QuizDraftResult {
  let candidate: unknown;
  try {
    candidate = JSON.parse(draft) as unknown;
  } catch (error) {
    return { valid: false, errors: [error instanceof Error ? error.message : "Invalid JSON"] };
  }
  const result = validateQuiz(candidate);
  if (result.success) return { quiz: result.data, valid: true };
  return {
    ...(canBuildQuiz(candidate) ? { quiz: candidate } : {}),
    errors: result.error.issues.map((issue) => `${issue.path.join(".") || "Quiz"}: ${issue.message}`),
    valid: false,
  };
}

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function HostDashboard() {
  const navigate = useNavigate();
  const [hostId, setHostId] = useState<string>();
  const [hostIdInput, setHostIdInput] = useState("");
  const [roomName, setRoomName] = useState("");
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [selected, setSelected] = useState<QuizRecord>();
  const [draft, setDraft] = useState(() => JSON.stringify(starterQuiz(), null, 2));
  const [status, setStatus] = useState(() => loadHostId() ? "Loading your quiz library…" : "Choose a host ID to load or create your quiz library.");
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => parseQuizDraft(draft), [draft]);

  async function reload(id: string) {
    setQuizzes(await hostApi.listQuizzes(id));
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const savedHostId = loadHostId();
        if (!savedHostId) return;
        await hostApi.createHost(savedHostId);
        const rows = await hostApi.listQuizzes(savedHostId);
        if (!cancelled) {
          setHostId(savedHostId);
          setHostIdInput(savedHostId);
          setQuizzes(rows);
          setStatus("");
        }
      } catch (error) {
        if (!cancelled) setStatus(error instanceof Error ? error.message : "Could not load your quiz library");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function chooseHostId(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = hostIdInput.trim();
    if (!id || id === "." || id === ".." || id.length > 100 || !/^[A-Za-z0-9._-]+$/.test(id)) {
      setStatus("Use 1–100 letters, numbers, dots, underscores, or hyphens for the host ID (not just dots).");
      return;
    }
    setBusy(true);
    try {
      await hostApi.createHost(id);
      saveHostId(id);
      setHostId(id);
      setQuizzes(await hostApi.listQuizzes(id));
      setStatus("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not open that host ID");
    } finally { setBusy(false); }
  }

  function startNew() {
    setSelected(undefined);
    setDraft(JSON.stringify(starterQuiz(), null, 2));
    setStatus("New quiz draft");
  }

  async function editQuiz(id: string) {
    if (!hostId) return;
    setBusy(true);
    try {
      const record = await hostApi.getQuiz(hostId, id);
      setSelected(record);
      setDraft(JSON.stringify(record.definition, null, 2));
      setStatus(`Editing “${record.title}”`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not open quiz");
    } finally { setBusy(false); }
  }

  async function saveQuiz() {
    if (!hostId || !parsed.valid || !parsed.quiz) return;
    setBusy(true);
    try {
      const record = selected
        ? await hostApi.updateQuiz(hostId, selected.id, parsed.quiz)
        : await hostApi.createQuiz(hostId, parsed.quiz);
      setSelected(record);
      setDraft(JSON.stringify(record.definition, null, 2));
      await reload(hostId);
      setStatus("Quiz saved");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not save quiz");
    } finally { setBusy(false); }
  }

  async function importFile(file?: File) {
    if (!hostId || !file) return;
    setBusy(true);
    try {
      const record = await hostApi.importQuiz(hostId, await file.text());
      setSelected(record);
      setDraft(JSON.stringify(record.definition, null, 2));
      await reload(hostId);
      setStatus(`Imported “${record.title}”`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not import quiz");
    } finally { setBusy(false); }
  }

  async function exportCurrent(flatten = false) {
    if (!hostId || !selected) return;
    try {
      download(`${selected.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`, await hostApi.exportQuiz(hostId, selected.id, flatten));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not export quiz");
    }
  }

  async function deleteCurrent() {
    if (!hostId || !selected || !window.confirm(`Delete “${selected.title}”?`)) return;
    setBusy(true);
    try {
      await hostApi.deleteQuiz(hostId, selected.id);
      await reload(hostId);
      startNew();
      setStatus("Quiz deleted");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not delete quiz");
    } finally { setBusy(false); }
  }

  async function launchRoom() {
    if (!hostId || !selected || !roomName.trim()) return;
    setBusy(true);
    try {
      const room = await hostApi.createRoom(hostId, selected.id, roomName.trim());
      navigate(`/host/${encodeURIComponent(hostId)}/${encodeURIComponent(room.roomName)}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not create room");
    } finally { setBusy(false); }
  }

  if (!hostId) return <section className="page-shell host-identity-page">
    <p className="eyebrow">HOST STUDIO</p>
    <h1>Choose your host ID.</h1>
    <p className="lede">Use the same ID to open your saved quizzes on this device or another one.</p>
    <form className="join-form panel" onSubmit={(event) => void chooseHostId(event)}>
      <label>Host ID<input autoFocus autoComplete="username" maxLength={100} value={hostIdInput} onChange={(event) => setHostIdInput(event.currentTarget.value)} placeholder="for example, alex-quizzes" /></label>
      {status && <p role="status" className="muted">{status}</p>}
      <button className="button button-primary" disabled={busy || !hostIdInput.trim()} type="submit">Continue</button>
    </form>
    <p className="muted">Use the same spelling to return to your quizzes. Host IDs are case-sensitive.</p>
  </section>;

  return (
    <section className="page-shell">
      <div className="page-heading">
        <div><p className="eyebrow">HOST STUDIO</p><h1>Your quizzes</h1><p className="lede">Shape a quiz, then open a live room for everyone to join.</p><p className="muted">Host ID: {hostId}</p></div>
        <div className="heading-actions">
          <Link className="button button-secondary" to="/history">Quiz history</Link>
          <label className="button button-secondary file-button">Import quiz file<input aria-label="Import quiz file" type="file" accept="application/json,.json" onChange={(event) => void importFile(event.currentTarget.files?.[0])} /></label>
          <button className="button button-primary" onClick={startNew}>New quiz</button>
        </div>
      </div>
      {status && <p className="status-line" role="status">{status}</p>}
      <div className="host-layout">
        <aside className="quiz-library panel">
          <h2>Library <span>{quizzes.length}</span></h2>
          {quizzes.length === 0 ? <p className="muted">Your saved quizzes will show up here.</p> : <ul>
            {quizzes.map((quiz) => <li key={quiz.id}>
              <button className={`quiz-list-item ${selected?.id === quiz.id ? "selected" : ""}`} onClick={() => void editQuiz(quiz.id)}>
                <strong>{quiz.title}</strong><span>{new Date(quiz.updatedAt).toLocaleDateString()}</span>
              </button>
            </li>)}
          </ul>}
        </aside>
        <section className="quiz-editor panel" aria-label="Quiz editor">
          <div className="editor-heading"><div><p className="eyebrow">{selected ? "EDIT QUIZ" : "NEW DRAFT"}</p><h2>{selected?.title ?? "Build a quiz"}</h2></div>
            {selected && <button className="text-button danger" onClick={() => void deleteCurrent()}>Delete</button>}
          </div>
          {parsed.quiz
            ? <QuizBuilder key={selected?.id ?? "new-quiz"} quiz={parsed.quiz} onChange={(quiz) => setDraft(JSON.stringify(quiz, null, 2))} />
            : <p className="validation-error" role="alert">This draft needs a valid quiz structure before it can be edited.</p>}
          <div className={parsed.errors ? "validation-error" : "validation-ok"} role="status">
            {parsed.errors ? parsed.errors.slice(0, 3).join(" · ") : "Quiz structure is valid"}
          </div>
          <div className="editor-actions">
            <button className="button button-primary" disabled={busy || !parsed.valid || !parsed.quiz} onClick={() => void saveQuiz()}>{selected ? "Save changes" : "Save quiz"}</button>
            {selected && <>
              <button className="button button-secondary" disabled={busy} onClick={() => void exportCurrent()}>Export</button>
              <button className="button button-secondary" disabled={busy} onClick={() => void exportCurrent(true)}>Export flattened</button>
              <label className="room-name-field">Room name<input maxLength={64} value={roomName} onChange={(event) => setRoomName(event.currentTarget.value)} placeholder="final-round" /></label>
              <button className="button button-secondary" disabled={busy || !roomName.trim()} onClick={() => void launchRoom()}>Create room</button>
            </>}
          </div>
          <p className="editor-help">Set up questions and rounds here. Advanced question settings include hints, timing, scoring, and hint voting. The server checks the quiz before saving.</p>
        </section>
      </div>
      <p className="back-link"><Link to="/">← Back home</Link></p>
    </section>
  );
}
