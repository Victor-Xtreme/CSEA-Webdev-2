import { useState } from "react";
import type { Quiz } from "@quizroom/schema";

type QuizRound = Quiz["rounds"][number];
type QuizQuestion = QuizRound["questions"][number];
export type EditorQuestionType = QuizQuestion["type"];
export type EditorSegment = QuizRound["segment"];

function FieldCaption({ children, help }: { children: string; help: string }) {
  return <span className="builder-field-caption">{children}<span className="field-tooltip" tabIndex={0} role="img" aria-label={help} data-tooltip={help}>i</span></span>;
}

function numberDraft(value: string): number {
  return (value === "" ? "" : Number(value)) as unknown as number;
}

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
    revealAnswers: "immediate",
    closeWhenAllAnswered: true,
    questions: [newQuestion("trueFalse", 1)],
  };
}

export function changeRoundSegment(round: QuizRound, segment: EditorSegment): QuizRound {
  const base = {
    id: round.id,
    title: round.title,
    questions: round.questions,
    ...(round.revealAnswers ? { revealAnswers: round.revealAnswers } : {}),
    ...(round.defaults ? { defaults: round.defaults } : {}),
    ...(segment === "buzzer" && round.tiebreak ? { tiebreak: round.tiebreak } : {}),
  };
  switch (segment) {
    case "everyone":
      return { ...base, segment, closeWhenAllAnswered: true };
    case "buzzer":
      return { ...base, segment, buzz: { answerWindowSec: 10, lockoutAfterWrong: true } };
    case "roundRobin":
      return {
        ...base,
        segment,
        turn: { order: "sequential", passTo: ["random", "selected"], allowCancel: true, maxPasses: -1, onAllPassed: "reveal", onWrong: "pass" },
      };
  }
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
      <section className="builder-defaults" aria-labelledby="quiz-defaults-heading">
        <div className="builder-section-heading">
          <div><p className="builder-section-kicker">QUIZ SETUP</p><h3 id="quiz-defaults-heading">Quiz defaults</h3><p>Applied throughout the quiz unless a round or question changes them.</p></div>
        </div>
        <label className="field-label" htmlFor="quiz-title">Quiz title</label>
        <input id="quiz-title" value={quiz.title} maxLength={300} onChange={(event) => onChange({ ...quiz, title: event.currentTarget.value })} />
        <div className="settings-row">
          <label><FieldCaption help="Default time allowed for each question. A round or question can override it.">Question timer (seconds)</FieldCaption><input type="number" min={1} max={3600} value={quiz.defaults?.timeLimitSec ?? 20} onChange={(event) => onChange({ ...quiz, defaults: { ...quiz.defaults, timeLimitSec: numberDraft(event.currentTarget.value) } })} /></label>
          <label><FieldCaption help="Points awarded for a correct answer, unless a round or question overrides this value.">Correct answer points</FieldCaption><input type="number" value={quiz.defaults?.scoring?.correct ?? 10} onChange={(event) => onChange({ ...quiz, defaults: { ...quiz.defaults, scoring: { ...quiz.defaults?.scoring, correct: numberDraft(event.currentTarget.value) } } })} /></label>
          <label><FieldCaption help="Points awarded or deducted for an incorrect answer, unless a round or question overrides this value.">Incorrect answer points</FieldCaption><input type="number" value={quiz.defaults?.scoring?.incorrect ?? 0} onChange={(event) => onChange({ ...quiz, defaults: { ...quiz.defaults, scoring: { ...quiz.defaults?.scoring, incorrect: numberDraft(event.currentTarget.value) } } })} /></label>
          <label><FieldCaption help="Points awarded when a player does not answer, unless a round or question overrides this value.">No answer points</FieldCaption><input type="number" value={quiz.defaults?.scoring?.noAnswer ?? 0} onChange={(event) => onChange({ ...quiz, defaults: { ...quiz.defaults, scoring: { ...quiz.defaults?.scoring, noAnswer: numberDraft(event.currentTarget.value) } } })} /></label>
          <label><FieldCaption help="Randomizes multiple-choice option order for questions unless a round or question overrides this setting.">Shuffle answer options</FieldCaption>
            <select value={quiz.defaults?.shuffleOptions === undefined ? "false" : String(quiz.defaults.shuffleOptions)} onChange={(event) => onChange({ ...quiz, defaults: { ...quiz.defaults, shuffleOptions: event.currentTarget.value === "true" } })}>
              <option value="false">Keep authored order</option><option value="true">Shuffle</option>
            </select>
          </label>
        </div>
        <label className="inline-check leaderboard-setting"><input type="checkbox" checked={quiz.showLeaderboard !== false} onChange={(event) => onChange({ ...quiz, showLeaderboard: event.currentTarget.checked })} /> Show leaderboard to players and on the display</label>
      </section>
      <div className="builder-section-heading builder-rounds-heading">
        <div><p className="builder-section-kicker">QUIZ CONTENT</p><h3>Rounds</h3><p>Group questions by format and reveal settings.</p></div>
        <span className="builder-count">{quiz.rounds.length} {quiz.rounds.length === 1 ? "round" : "rounds"}</span>
      </div>
      {quiz.rounds.map((round, roundIndex) => (
        <section className="builder-round" key={round.id}>
          <div className="builder-round-heading">
            <label>Round {roundIndex + 1}<input value={round.title} maxLength={300} onChange={(event) => changeRound(roundIndex, (current) => ({ ...current, title: event.currentTarget.value }))} /></label>
            <label>Segment<select value={round.segment} onChange={(event) => changeRound(roundIndex, (current) => changeRoundSegment(current, event.currentTarget.value as EditorSegment))}>
              <option value="everyone">Everyone answers</option><option value="roundRobin">Round robin</option><option value="buzzer">Buzzer</option>
            </select></label>
            <label>Reveal answers<select value={round.revealAnswers ?? "immediate"} onChange={(event) => changeRound(roundIndex, (current) => ({ ...current, revealAnswers: event.currentTarget.value as NonNullable<QuizRound["revealAnswers"]> }))}>
              <option value="immediate">After each question</option><option value="endOfRound">At end of round</option><option value="endOfQuiz">At end of quiz</option><option value="never">Never</option>
            </select></label>
            <span className="builder-count">{round.questions.length} {round.questions.length === 1 ? "question" : "questions"}</span>
            <button className="text-button danger" disabled={quiz.rounds.length <= 1} onClick={() => onChange({ ...quiz, rounds: quiz.rounds.filter((_, index) => index !== roundIndex) })}>Remove round</button>
          </div>
          <details className="question-advanced round-defaults">
            <summary>Round defaults (override quiz defaults)</summary>
            <div className="advanced-settings">
              <label><FieldCaption help="Time allowed for each question in this round. Leave blank to use the quiz default.">Question timer (seconds)</FieldCaption>
                <input type="number" min={1} max={3600} value={round.defaults?.timeLimitSec ?? ""} onChange={(event) => {
                  const value = event.currentTarget.value;
                  changeRound(roundIndex, (current) => ({ ...current, defaults: { ...current.defaults, timeLimitSec: value === "" ? undefined : Number(value) } }));
                }} />
              </label>
              <label><FieldCaption help="Points for a correct answer in this round. Leave blank to use the quiz default.">Correct answer points</FieldCaption>
                <input type="number" value={round.defaults?.scoring?.correct ?? ""} onChange={(event) => {
                  const value = event.currentTarget.value;
                  changeRound(roundIndex, (current) => ({ ...current, defaults: { ...current.defaults, scoring: { ...current.defaults?.scoring, correct: value === "" ? undefined : Number(value) } } }));
                }} />
              </label>
              <label><FieldCaption help="Points awarded or deducted for a wrong answer in this round. Leave blank to use the quiz default.">Incorrect answer points</FieldCaption>
                <input type="number" value={round.defaults?.scoring?.incorrect ?? ""} onChange={(event) => {
                  const value = event.currentTarget.value;
                  changeRound(roundIndex, (current) => ({ ...current, defaults: { ...current.defaults, scoring: { ...current.defaults?.scoring, incorrect: value === "" ? undefined : Number(value) } } }));
                }} />
              </label>
              <label><FieldCaption help="Points for no answer in this round. Leave blank to use the quiz default.">No answer points</FieldCaption>
                <input type="number" value={round.defaults?.scoring?.noAnswer ?? ""} onChange={(event) => {
                  const value = event.currentTarget.value;
                  changeRound(roundIndex, (current) => ({ ...current, defaults: { ...current.defaults, scoring: { ...current.defaults?.scoring, noAnswer: value === "" ? undefined : Number(value) } } }));
                }} />
              </label>
              <label><FieldCaption help="Fraction of connected players who must vote before the next hint is revealed. Leave blank to use the quiz default.">Hint vote share</FieldCaption>
                <input type="number" min={0.01} max={1} step={0.01} value={round.defaults?.hintVoting?.ratio ?? ""} onChange={(event) => {
                  const value = event.currentTarget.value;
                  changeRound(roundIndex, (current) => ({ ...current, defaults: { ...current.defaults, hintVoting: { ...current.defaults?.hintVoting, ratio: value === "" ? undefined : Number(value) } } }));
                }} />
              </label>
              <label><FieldCaption help="Minimum number of votes needed to reveal a hint, even when the share threshold is lower. Leave blank to use the quiz default.">Minimum hint votes</FieldCaption>
                <input type="number" min={1} step={1} value={round.defaults?.hintVoting?.minVotes ?? ""} onChange={(event) => {
                  const value = event.currentTarget.value;
                  changeRound(roundIndex, (current) => ({ ...current, defaults: { ...current.defaults, hintVoting: { ...current.defaults?.hintVoting, minVotes: value === "" ? undefined : Number(value) } } }));
                }} />
              </label>
              <label><FieldCaption help="Choose whether this round randomizes option order, keeps authored order, or follows the quiz default.">Shuffle answer options</FieldCaption>
                <select value={round.defaults?.shuffleOptions === undefined ? "inherit" : String(round.defaults.shuffleOptions)} onChange={(event) => {
                  const value = event.currentTarget.value;
                  changeRound(roundIndex, (current) => ({ ...current, defaults: { ...current.defaults, shuffleOptions: value === "inherit" ? undefined : value === "true" } }));
                }}>
                  <option value="inherit">Use quiz default</option><option value="true">Shuffle</option><option value="false">Keep authored order</option>
                </select>
              </label>
            </div>
          </details>
          {round.segment === "buzzer" && <div className="segment-settings">
            <label>Answer window (seconds)<input type="number" min={1} max={3600} value={round.buzz.answerWindowSec} onChange={(event) => changeRound(roundIndex, (current) => current.segment === "buzzer" ? { ...current, buzz: { ...current.buzz, answerWindowSec: numberDraft(event.currentTarget.value) } } : current)} /></label>
            <label className="inline-check"><input type="checkbox" checked={round.buzz.lockoutAfterWrong} onChange={(event) => changeRound(roundIndex, (current) => current.segment === "buzzer" ? { ...current, buzz: { ...current.buzz, lockoutAfterWrong: event.currentTarget.checked } } : current)} /> Lock out after a wrong answer</label>
            <label className="inline-check"><input type="checkbox" checked={Boolean(round.tiebreak)} onChange={(event) => changeRound(roundIndex, (current) => current.segment === "buzzer" ? { ...current, ...(event.currentTarget.checked ? { tiebreak: true } : { tiebreak: undefined }) } : current)} /> Use as a tie-break</label>
          </div>}
          {round.segment === "roundRobin" && <div className="segment-settings">
            <label>Turn order<select value={round.turn.order} onChange={(event) => changeRound(roundIndex, (current) => current.segment === "roundRobin" ? { ...current, turn: { ...current.turn, order: event.currentTarget.value as "sequential" | "random" } } : current)}><option value="sequential">In join order</option><option value="random">Random</option></select></label>
            <label><FieldCaption help="Set -1 to give every eligible player one turn. Nonnegative values limit the number of passes.">Maximum passes (-1 = everyone)</FieldCaption><input type="number" min={-1} max={100} value={round.turn.maxPasses} onChange={(event) => changeRound(roundIndex, (current) => current.segment === "roundRobin" ? { ...current, turn: { ...current.turn, maxPasses: numberDraft(event.currentTarget.value) } } : current)} /></label>
            <label>When everyone passes<select value={round.turn.onAllPassed} onChange={(event) => changeRound(roundIndex, (current) => current.segment === "roundRobin" ? { ...current, turn: { ...current.turn, onAllPassed: event.currentTarget.value as "reveal" | "cancel" } } : current)}><option value="reveal">Reveal answer</option><option value="cancel">Cancel question</option></select></label>
            <label>When an answer is wrong<select value={round.turn.onWrong} onChange={(event) => changeRound(roundIndex, (current) => current.segment === "roundRobin" ? { ...current, turn: { ...current.turn, onWrong: event.currentTarget.value as "pass" | "close" } } : current)}><option value="close">Close question</option><option value="pass">Pass to next player</option></select></label>
            <label className="inline-check"><input type="checkbox" checked={round.turn.passTo.includes("random")} onChange={(event) => changeRound(roundIndex, (current) => current.segment === "roundRobin" ? { ...current, turn: { ...current.turn, passTo: event.currentTarget.checked ? [...new Set([...current.turn.passTo, "random" as const])] : current.turn.passTo.filter((option) => option !== "random") } } : current)} /> Allow a random next player</label>
            <label className="inline-check"><input type="checkbox" checked={round.turn.passTo.includes("selected")} onChange={(event) => changeRound(roundIndex, (current) => current.segment === "roundRobin" ? { ...current, turn: { ...current.turn, passTo: event.currentTarget.checked ? [...new Set([...current.turn.passTo, "selected" as const])] : current.turn.passTo.filter((option) => option !== "selected") } } : current)} /> Let the host choose the next player</label>
            <label className="inline-check"><input type="checkbox" checked={round.turn.allowCancel} onChange={(event) => changeRound(roundIndex, (current) => current.segment === "roundRobin" ? { ...current, turn: { ...current.turn, allowCancel: event.currentTarget.checked } } : current)} /> Allow cancel</label>
          </div>}
          {round.questions.map((question, questionIndex) => (
            <article className="builder-question" key={question.id}>
              <div className="builder-question-heading">
                <h3>Question {questionIndex + 1}</h3>
                <label>Type<select value={question.type} onChange={(event) => changeQuestion(roundIndex, questionIndex, (current) => newQuestion(event.currentTarget.value as EditorQuestionType, questionIndex + 1, current))}>
                  <option value="trueFalse">True / false</option><option value="mcq">Multiple choice</option><option value="text">Text</option><option value="numeric">Number</option>
                </select></label>
                <button className="text-button danger" disabled={round.questions.length <= 1} onClick={() => changeRound(roundIndex, (current) => ({ ...current, questions: current.questions.filter((_, index) => index !== questionIndex) }))}>Remove</button>
              </div>
              <label className="field-label">Prompt<textarea rows={2} value={question.prompt.text} onChange={(event) => changeQuestion(roundIndex, questionIndex, (current) => ({ ...current, prompt: { ...current.prompt, text: event.currentTarget.value } }))} /></label>
              <AnswerEditor question={question} onChange={(update) => changeQuestion(roundIndex, questionIndex, update)} />
              <QuestionAdvanced question={question} onChange={(update) => changeQuestion(roundIndex, questionIndex, update)} />
            </article>
          ))}
          <button className="button button-secondary" onClick={() => changeRound(roundIndex, (current) => ({ ...current, questions: [...current.questions, newQuestion("trueFalse", current.questions.length + 1)] }))}>Add question</button>
        </section>
      ))}
      <button className="button button-secondary" onClick={addRound}>Add round</button>
    </div>
  );
}

function QuestionAdvanced({ question, onChange }: { question: QuizQuestion; onChange(update: (question: QuizQuestion) => QuizQuestion): void }) {
  return (
    <details className="question-advanced">
      <summary>Advanced options</summary>
      <div className="advanced-settings">
        <label><FieldCaption help="Add an HTTPS image URL to show with the prompt. Provide an image description below for accessibility.">Question image URL</FieldCaption>
          <input type="url" value={question.prompt.image?.url ?? ""} placeholder="https://example.com/image.jpg" onChange={(event) => {
            const value = event.currentTarget.value;
            onChange((current) => ({
              ...current,
              prompt: {
                ...current.prompt,
                image: value === "" ? undefined : {
                  url: value,
                  description: current.prompt.image?.description ?? "",
                },
              },
            }));
          }} />
        </label>
        {question.prompt.image && <label><FieldCaption help="Describe the image for players using screen readers.">Image description</FieldCaption>
          <input value={question.prompt.image.description} onChange={(event) => {
            const value = event.currentTarget.value;
            onChange((current) => current.prompt.image
              ? { ...current, prompt: { ...current.prompt, image: { ...current.prompt.image, description: value } } }
              : current);
          }} />
        </label>}
        <label><FieldCaption help="Time allowed for this question. Leave blank to use the round default, then the quiz default.">Question timer (seconds)</FieldCaption>
          <input type="number" min={1} max={3600} value={question.settings?.timeLimitSec ?? ""} onChange={(event) => {
            const value = event.currentTarget.value;
            onChange((current) => ({ ...current, settings: { ...current.settings, timeLimitSec: value === "" ? undefined : Number(value) } }));
          }} />
        </label>
        <label><FieldCaption help="Points for a correct answer. Leave blank to use the round default, then the quiz default.">Correct answer points</FieldCaption>
          <input type="number" value={question.settings?.scoring?.correct ?? ""} onChange={(event) => {
            const value = event.currentTarget.value;
            onChange((current) => ({ ...current, settings: { ...current.settings, scoring: { ...current.settings?.scoring, correct: value === "" ? undefined : Number(value) } } }));
          }} />
        </label>
        <label><FieldCaption help="Points awarded or deducted for a wrong answer. Leave blank to use the round default, then the quiz default.">Incorrect answer points</FieldCaption>
          <input type="number" value={question.settings?.scoring?.incorrect ?? ""} onChange={(event) => {
            const value = event.currentTarget.value;
            onChange((current) => ({ ...current, settings: { ...current.settings, scoring: { ...current.settings?.scoring, incorrect: value === "" ? undefined : Number(value) } } }));
          }} />
        </label>
        <label><FieldCaption help="Points for no answer. Leave blank to use the round default, then the quiz default.">No answer points</FieldCaption>
          <input type="number" value={question.settings?.scoring?.noAnswer ?? ""} onChange={(event) => {
            const value = event.currentTarget.value;
            onChange((current) => ({ ...current, settings: { ...current.settings, scoring: { ...current.settings?.scoring, noAnswer: value === "" ? undefined : Number(value) } } }));
          }} />
        </label>
        <label><FieldCaption help="Fraction of connected players who must vote before the next hint is revealed. Leave blank to inherit the round and quiz defaults.">Hint vote share</FieldCaption>
          <input type="number" min={0.01} max={1} step={0.01} value={question.settings?.hintVoting?.ratio ?? ""} onChange={(event) => {
            const value = event.currentTarget.value;
            onChange((current) => ({ ...current, settings: { ...current.settings, hintVoting: { ...current.settings?.hintVoting, ratio: value === "" ? undefined : Number(value) } } }));
          }} />
        </label>
        <label><FieldCaption help="Minimum number of votes needed to reveal a hint. Leave blank to inherit the round and quiz defaults.">Minimum hint votes</FieldCaption>
          <input type="number" min={1} step={1} value={question.settings?.hintVoting?.minVotes ?? ""} onChange={(event) => {
            const value = event.currentTarget.value;
            onChange((current) => ({ ...current, settings: { ...current.settings, hintVoting: { ...current.settings?.hintVoting, minVotes: value === "" ? undefined : Number(value) } } }));
          }} />
        </label>
      </div>
      <HintsEditor key={question.id} question={question} onChange={onChange} />
    </details>
  );
}

function HintsEditor({ question, onChange }: { question: QuizQuestion; onChange(update: (question: QuizQuestion) => QuizQuestion): void }) {
  const [hintsText, setHintsText] = useState((question.hints ?? []).join("\n"));
  return (
    <label className="field-label">Hints (one per line)
      <textarea
        rows={3}
        value={hintsText}
        placeholder="Add optional hints players can vote to reveal"
        onChange={(event) => {
          const value = event.currentTarget.value;
          setHintsText(value);
          const hints = value.split("\n").map((hint) => hint.trim()).filter(Boolean);
          onChange((current) => ({ ...current, hints: hints.length ? hints : undefined }));
        }}
      />
    </label>
  );
}

function AnswerEditor({ question, onChange }: { question: QuizQuestion; onChange(update: (question: QuizQuestion) => QuizQuestion): void }) {
  if (question.type === "trueFalse") return <label className="answer-control">Correct answer<select value={String(question.correct)} onChange={(event) => onChange((current) => current.type === "trueFalse" ? { ...current, correct: event.currentTarget.value === "true" } : current)}><option value="true">True</option><option value="false">False</option></select></label>;
  if (question.type === "text") return <label className="answer-control">Accepted answer<input value={question.accepted[0] ?? ""} onChange={(event) => onChange((current) => current.type === "text" ? { ...current, accepted: [event.currentTarget.value] } : current)} /></label>;
  if (question.type === "numeric") return <label className="answer-control">Correct number<input type="number" value={question.correct} onChange={(event) => onChange((current) => current.type === "numeric" ? { ...current, correct: numberDraft(event.currentTarget.value) } : current)} /></label>;
  return <fieldset className="options-editor"><legend>Choices <span className="muted">(check every accepted answer)</span></legend>
    {question.options.map((option, index) => <div className="option-row" key={option.id}>
      <input aria-label={`Choice ${index + 1}`} value={option.text} onChange={(event) => onChange((current) => current.type === "mcq" ? { ...current, options: current.options.map((item) => item.id === option.id ? { ...item, text: event.currentTarget.value } : item) } : current)} />
      <label><input type="checkbox" checked={question.correct.includes(option.id)} onChange={(event) => onChange((current) => current.type === "mcq" ? { ...current, correct: event.currentTarget.checked ? [...new Set([...current.correct, option.id])] : current.correct.filter((id) => id !== option.id) } : current)} /> Correct</label>
      <button className="text-button danger" disabled={question.options.length <= 2} aria-label={`Remove choice ${index + 1}`} onClick={() => onChange((current) => current.type === "mcq" ? { ...current, options: current.options.filter((item) => item.id !== option.id), correct: current.correct.filter((id) => id !== option.id) } : current)}>Remove</button>
    </div>)}
    <button className="text-button" onClick={() => onChange((current) => current.type === "mcq" ? { ...current, options: [...current.options, { id: `option-${crypto.randomUUID()}`, text: `Option ${current.options.length + 1}` }] } : current)}>+ Add choice</button>
  </fieldset>;
}
