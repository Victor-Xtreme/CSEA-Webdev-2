import type { RevealView } from "@quizroom/schema";

export function AnswerRevealHistory({ reveals }: { reveals: RevealView[] }) {
  if (!reveals.length) return null;
  return <details className="answer-reveal-history">
    <summary>Review released answers ({reveals.length})</summary>
    <ol>{reveals.map((reveal) => {
      const correct = reveal.results.filter((result) => result.result === "correct").length;
      const incorrect = reveal.results.filter((result) => result.result === "incorrect").length;
      const answer = Array.isArray(reveal.answer) ? reveal.answer.join(", ") : String(reveal.answer);
      return <li key={reveal.questionId}>
        <strong>{reveal.roundTitle ?? "Round"} · {reveal.questionPrompt ?? reveal.questionId}</strong>
        <span>Answer: {answer}</span>
        <small>{correct} correct · {incorrect} incorrect</small>
      </li>;
    })}</ol>
  </details>;
}
