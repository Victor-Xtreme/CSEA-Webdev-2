import type { Quiz } from "@quizroom/schema";

type QuizRound = Quiz["rounds"][number];
type QuizQuestion = QuizRound["questions"][number];
export type EditorQuestionType = QuizQuestion["type"];

export function newQuestion(type: EditorQuestionType = "trueFalse", index = 1, existing?: QuizQuestion): QuizQuestion {
  const base = {
    id: existing?.id ?? `question-${crypto.randomUUID()}`,
    prompt: existing?.prompt ?? { text: `Question ${index}` },
    ...(existing?.hints ? { hints: existing.hints } : {}),
    ...(existing?.settings ? { settings: existing.settings } : {}),
  };
  switch (type) {
    case "trueFalse": return { ...base, type, correct: true };
    case "mcq": return {
      ...base,
      type,
      options: [
        { id: "option-1", text: "Option 1" },
        { id: "option-2", text: "Option 2" },
      ],
      correct: ["option-1"],
    };
    case "text": return { ...base, type, accepted: ["Answer"], judge: "auto" };
    case "numeric": return { ...base, type, correct: 0 };
  }
}

export function newEveryoneRound(index = 1): QuizRound {
  return {
    id: `round-${crypto.randomUUID()}`,
    title: `Round ${index}`,
    segment: "everyone",
    closeWhenAllAnswered: true,
    questions: [newQuestion("trueFalse", 1)],
  };
}

export function QuizBuilder({ quiz, onChange }: { quiz: Quiz; onChange(quiz: Quiz): void }) {
  const changeRound = (roundIndex: number, update: (round: QuizRound) => QuizRound) => {
    const next = structuredClone(quiz);
    next.rounds[roundIndex] = update(next.rounds[roundIndex]!);
    onChange(next);
  };
  const changeQuestion = (roundIndex: number, questionIndex: number, update: (question: QuizQuestion) => QuizQuestion) => {
    changeRound(roundIndex, (round) => ({
      ...round,
      questions: round.questions.map((question, index) => index === questionIndex ? update(question) : question),
    }));
  };
  const addRound = () => onChange({ ...structuredClone(quiz), rounds: [...quiz.rounds, newEveryoneRound(quiz.rounds.length + 1)] });

  return (
    <div className="visual-builder">
      <label className="field-label" htmlFor="quiz-title">Quiz title</label>
      <input id="quiz-title" value={quiz.title} maxLength={300} onChange={(event) => onChange({ ...quiz, title: event.currentTarget.value })} />
      <div className="settings-row">
        <label>Question timer (seconds)<input type="number" min={1} max={3600} value={quiz.defaults?.timeLimitSec ?? 20} onChange={(event) => onChange({ ...quiz, defaults: { ...quiz.defaults, timeLimitSec: Number(event.currentTarget.value) } })} /></label>
        <label>Correct answer points<input type="number" value={quiz.defaults?.scoring?.correct ?? 10} onChange={(event) => onChange({ ...quiz, defaults: { ...quiz.defaults, scoring: { ...quiz.defaults?.scoring, correct: Number(event.currentTarget.value) } } })} /></label>
        <label>Incorrect answer points<input type="number" value={quiz.defaults?.scoring?.incorrect ?? 0} onChange={(event) => onChange({ ...quiz, defaults: { ...quiz.defaults, scoring: { ...quiz.defaults?.scoring, incorrect: Number(event.currentTarget.value) } } })} /></label>
      </div>
      {quiz.rounds.map((round, roundIndex) => (
        <section className="builder-round" key={round.id}>
          <div className="builder-round-heading">
            <label>Round {roundIndex + 1}<input value={round.title} maxLength={300} onChange={(event) => changeRound(roundIndex, (current) => ({ ...current, title: event.currentTarget.value }))} /></label>
            <button className="text-button danger" disabled={quiz.rounds.length <= 1} onClick={() => onChange({ ...quiz, rounds: quiz.rounds.filter((_, index) => index !== roundIndex) })}>Remove round</button>
          </div>
          {round.questions.map((question, questionIndex) => (
            <article className="builder-question" key={question.id}>
              <div className="builder-question-heading">
                <h3>Question {questionIndex + 1}</h3>
                <label>Type<select value={question.type} onChange={(event) => changeQuestion(roundIndex, questionIndex, () => newQuestion(event.currentTarget.value as EditorQuestionType, questionIndex + 1))}>
                  <option value="trueFalse">True / false</option><option value="mcq">Multiple choice</option><option value="text">Text</option><option value="numeric">Number</option>
                </select></label>
                <button className="text-button danger" disabled={round.questions.length <= 1} onClick={() => changeRound(roundIndex, (current) => ({ ...current, questions: current.questions.filter((_, index) => index !== questionIndex) }))}>Remove</button>
              </div>
              <label className="field-label">Prompt<textarea rows={2} value={question.prompt.text} onChange={(event) => changeQuestion(roundIndex, questionIndex, (current) => ({ ...current, prompt: { ...current.prompt, text: event.currentTarget.value } }))} /></label>
              <AnswerEditor question={question} onChange={(update) => changeQuestion(roundIndex, questionIndex, update)} />
            </article>
          ))}
          <button className="button button-secondary" onClick={() => changeRound(roundIndex, (current) => ({ ...current, questions: [...current.questions, newQuestion("trueFalse", current.questions.length + 1)] }))}>Add question</button>
        </section>
      ))}
      <button className="button button-secondary" onClick={addRound}>Add round</button>
    </div>
  );
}

function AnswerEditor({ question, onChange }: { question: QuizQuestion; onChange(update: (question: QuizQuestion) => QuizQuestion): void }) {
  if (question.type === "trueFalse") return <label className="answer-control">Correct answer<select value={String(question.correct)} onChange={(event) => onChange((current) => current.type === "trueFalse" ? { ...current, correct: event.currentTarget.value === "true" } : current)}><option value="true">True</option><option value="false">False</option></select></label>;
  if (question.type === "text") return <label className="answer-control">Accepted answer<input value={question.accepted[0] ?? ""} onChange={(event) => onChange((current) => current.type === "text" ? { ...current, accepted: [event.currentTarget.value] } : current)} /></label>;
  if (question.type === "numeric") return <label className="answer-control">Correct number<input type="number" value={question.correct} onChange={(event) => onChange((current) => current.type === "numeric" ? { ...current, correct: Number(event.currentTarget.value) } : current)} /></label>;
  return <fieldset className="options-editor"><legend>Choices <span className="muted">(check every accepted answer)</span></legend>
    {question.options.map((option, index) => <div className="option-row" key={option.id}>
      <input aria-label={`Choice ${index + 1}`} value={option.text} onChange={(event) => onChange((current) => current.type === "mcq" ? { ...current, options: current.options.map((item) => item.id === option.id ? { ...item, text: event.currentTarget.value } : item) } : current)} />
      <label><input type="checkbox" checked={question.correct.includes(option.id)} onChange={(event) => onChange((current) => current.type === "mcq" ? { ...current, correct: event.currentTarget.checked ? [...new Set([...current.correct, option.id])] : current.correct.filter((id) => id !== option.id) } : current)} /> Correct</label>
      <button className="text-button danger" disabled={question.options.length <= 2} aria-label={`Remove choice ${index + 1}`} onClick={() => onChange((current) => current.type === "mcq" ? { ...current, options: current.options.filter((item) => item.id !== option.id), correct: current.correct.filter((id) => id !== option.id) } : current)}>Remove</button>
    </div>)}
    <button className="text-button" onClick={() => onChange((current) => current.type === "mcq" ? { ...current, options: [...current.options, { id: `option-${crypto.randomUUID()}`, text: `Option ${current.options.length + 1}` }] } : current)}>+ Add choice</button>
  </fieldset>;
}
