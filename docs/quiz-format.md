# Quiz file format

Quizroom imports and exports UTF-8 JSON. `schemaVersion` is required and is `1` for the current format. The complete runtime contract lives in `packages/schema/src/quiz`; use `importQuiz` and `exportQuiz` rather than parsing or serializing quiz JSON directly.

## Top-level shape

```json
{
  "schemaVersion": 1,
  "title": "Friday Night Quiz",
  "description": "Optional description",
  "language": "en",
  "defaults": {
    "timeLimitSec": 20,
    "shuffleOptions": true,
    "scoring": {
      "correct": 10,
      "incorrect": 0,
      "noAnswer": 0,
      "speed": { "mode": "none" }
    },
    "hintVoting": { "ratio": 0.33, "minVotes": 2 }
  },
  "rounds": []
}
```

At least one round and one question per round are required. Unknown keys are rejected so misspelled fields do not silently disappear. IDs must be unique throughout the quiz; option IDs must be unique within their question.

## Rounds and questions

Each round has `id`, `title`, `segment`, `questions`, and optional `defaults`, `tiebreak`, and `revealAnswers`. `revealAnswers` controls when answer keys and verdicts become visible to players and spectators: `immediate` (the default), `endOfRound`, `endOfQuiz`, or `never`. `everyone` rounds may set `closeWhenAllAnswered`. `buzzer` rounds require `buzz.answerWindowSec` and `buzz.lockoutAfterWrong`. `roundRobin` rounds require `turn` with order, passing, cancellation and wrong-answer rules. Tie-break rounds must use `buzzer`.

Question `type` is one of:

- `mcq`: `options` contain `{ id, text, pinned? }`; `correct` contains one or more option IDs.
- `trueFalse`: `correct` is a boolean.
- `text`: `accepted` contains normalized answer alternatives; `judge` may be `auto` or `host`.
- `numeric`: `correct` is a finite number and optional `tolerance` is absolute or percent. Numeric questions have no unit field.

Every question has a `prompt.text`. Optional prompt images use `{ "url": "https://…", "description": "…" }`; description is also the accessible text. Hints are ordered strings and each is voted on separately.

## Defaults and validation

Settings resolve from quiz to round to question. Objects merge by field, while a speed-scoring mode is replaced as a whole. Defaults are applied by `resolveQuiz`. Import rejects malformed JSON, unsupported schema versions, files larger than 1 MB, duplicate IDs, invalid MCQ references, invalid scoring rank order, and invalid tie-break placement. Import is untrusted input; applications should still enforce transport and storage limits.

The version 1 importer currently accepts version 1 only. Future versions should add explicit migration steps before widening the accepted shape.
