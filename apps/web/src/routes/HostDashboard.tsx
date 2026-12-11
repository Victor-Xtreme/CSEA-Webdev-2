import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { validateQuiz, type Quiz } from "@quizroom/schema";
import { ApiError, hostApi, type QuizRecord, type QuizSummary } from "../net/api.js";
import { loadHostToken, saveHostToken } from "../net/reconnect.js";
import { QuizBuilder } from "./QuizBuilder.js";

export function starterQuiz(): Quiz {
  return {
    schemaVersion: 1,
    title: "My first quiz",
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
  if (!isRecord(value) || typeof value.title !== "string" || !isRecord(value.defaults) || !isRecord(value.defaults.scoring) || !Array.isArray(value.rounds)) return false;
  return value.rounds.every((round) => {
    if (!isRecord(round) || typeof round.id !== "string" || typeof round.title !== "string" || !Array.isArray(round.questions)) return false;
    if (round.segment === "buzzer" && !isRecord(round.buzz)) return false;
    if (round.segment === "roundRobin" && !isRecord(round.turn)) return false;
    if (!["everyone", "buzzer", "roundRobin"].includes(String(round.segment))) return false;
    return round.questions.every((question) => {
      if (!isRecord(question) || typeof question.id !== "string" || !isRecord(question.prompt) || typeof question.prompt.text !== "string") return false;
      switch (question.type) {
        case "trueFalse": return typeof question.correct === "boolean";
        case "numeric": return typeof question.correct === "number";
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
  const [token, setToken] = useState<string>();
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [selected, setSelected] = useState<QuizRecord>();
  const [draft, setDraft] = useState(() => JSON.stringify(starterQuiz(), null, 2));
  const [status, setStatus] = useState("Loading your quiz library…");
  const [busy, setBusy] = useState(false);
  const [visualMode, setVisualMode] = useState(true);
  const parsed = useMemo(() => parseQuizDraft(draft), [draft]);

  async function reload(hostToken: string) {
    setQuizzes(await hostApi.listQuizzes(hostToken));
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        let hostToken = loadHostToken();
        if (!hostToken) {
          const created = await hostApi.createHost();
          hostToken = created.hostToken;
          saveHostToken(hostToken);
        }
        try {
          const rows = await hostApi.listQuizzes(hostToken);
          if (!cancelled) {
            setToken(hostToken);
            setQuizzes(rows);
            setStatus("");
          }
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401) throw error;
          const created = await hostApi.createHost();
          hostToken = created.hostToken;
          saveHostToken(hostToken);
          const rows = await hostApi.listQuizzes(hostToken);
          if (!cancelled) {
            setToken(hostToken);
            setQuizzes(rows);
            setStatus("");
          }
        }
      } catch (error) {
        if (!cancelled) setStatus(error instanceof Error ? error.message : "Could not load your quiz library");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  function startNew() {
    setSelected(undefined);
    setDraft(JSON.stringify(starterQuiz(), null, 2));
    setStatus("New quiz draft");
  }

  async function editQuiz(id: string) {
    if (!token) return;
    setBusy(true);
    try {
      const record = await hostApi.getQuiz(token, id);
      setSelected(record);
      setDraft(JSON.stringify(record.definition, null, 2));
      setStatus(`Editing “${record.title}”`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not open quiz");
    } finally { setBusy(false); }
  }

  async function saveQuiz() {
    if (!token || !parsed.valid || !parsed.quiz) return;
    setBusy(true);
    try {
      const record = selected
        ? await hostApi.updateQuiz(token, selected.id, parsed.quiz)
        : await hostApi.createQuiz(token, parsed.quiz);
      setSelected(record);
      setDraft(JSON.stringify(record.definition, null, 2));
      await reload(token);
      setStatus("Quiz saved");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not save quiz");
    } finally { setBusy(false); }
  }

  async function importFile(file?: File) {
    if (!token || !file) return;
    setBusy(true);
    try {
      const record = await hostApi.importQuiz(token, await file.text());
      setSelected(record);
      setDraft(JSON.stringify(record.definition, null, 2));
      await reload(token);
      setStatus(`Imported “${record.title}”`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not import quiz");
    } finally { setBusy(false); }
  }

  async function exportCurrent(flatten = false) {
    if (!token || !selected) return;
    try {
      download(`${selected.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`, await hostApi.exportQuiz(token, selected.id, flatten));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not export quiz");
    }
  }

  async function deleteCurrent() {
    if (!token || !selected || !window.confirm(`Delete “${selected.title}”?`)) return;
    setBusy(true);
    try {
      await hostApi.deleteQuiz(token, selected.id);
      await reload(token);
      startNew();
      setStatus("Quiz deleted");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not delete quiz");
    } finally { setBusy(false); }
  }

  async function launchRoom() {
    if (!token || !selected) return;
    setBusy(true);
    try {
      const room = await hostApi.createRoom(token, selected.id);
      navigate(`/host/${room.roomCode}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not create room");
    } finally { setBusy(false); }
  }

  return (
    <section className="page-shell">
      <div className="page-heading">
        <div><p className="eyebrow">HOST STUDIO</p><h1>Your quizzes</h1><p className="lede">Shape a quiz, then open a live room for everyone to join.</p></div>
        <div className="heading-actions">
          <label className="button button-secondary file-button">Import JSON<input aria-label="Import quiz JSON" type="file" accept="application/json,.json" onChange={(event) => void importFile(event.currentTarget.files?.[0])} /></label>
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
          <div className="editor-mode" role="tablist" aria-label="Quiz editor mode">
            <button role="tab" aria-selected={visualMode} className={visualMode ? "active" : ""} disabled={!parsed.quiz} onClick={() => setVisualMode(true)}>Visual builder</button>
            <button role="tab" aria-selected={!visualMode} className={!visualMode ? "active" : ""} onClick={() => setVisualMode(false)}>JSON</button>
          </div>
          {visualMode && parsed.quiz
            ? <QuizBuilder quiz={parsed.quiz} onChange={(quiz) => setDraft(JSON.stringify(quiz, null, 2))} />
            : <>
          <label className="field-label" htmlFor="quiz-json">Quiz definition (JSON)</label>
          <textarea id="quiz-json" spellCheck={false} value={draft} onChange={(event) => setDraft(event.currentTarget.value)} aria-describedby="quiz-validation" />
          <div id="quiz-validation" className={parsed.errors ? "validation-error" : "validation-ok"} aria-live="polite">
            {parsed.errors ? parsed.errors.slice(0, 3).join(" · ") : "Quiz structure is valid"}
          </div>
            </>}
          {visualMode && <div className={parsed.errors ? "validation-error" : "validation-ok"} role="status">
            {parsed.errors ? parsed.errors.slice(0, 3).join(" · ") : "Quiz structure is valid"}
          </div>}
          <div className="editor-actions">
            <button className="button button-primary" disabled={busy || !parsed.valid || !parsed.quiz} onClick={() => void saveQuiz()}>{selected ? "Save changes" : "Save quiz"}</button>
            {selected && <>
              <button className="button button-secondary" disabled={busy} onClick={() => void exportCurrent()}>Export</button>
              <button className="button button-secondary" disabled={busy} onClick={() => void exportCurrent(true)}>Export flattened</button>
              <button className="button button-secondary" disabled={busy} onClick={() => void launchRoom()}>Create room</button>
            </>}
          </div>
          <p className="editor-help">Use the visual builder for common quiz edits, or JSON mode for segment-specific settings, hints, images, and advanced options. The server validates every saved quiz.</p>
        </section>
      </div>
      <p className="back-link"><Link to="/">← Back home</Link></p>
    </section>
  );
}
