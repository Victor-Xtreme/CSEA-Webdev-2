# Quizroom — Project Roadmap

> Working name: **quizroom** (rename freely). Status: v1, decisions approved 2026-12-05.
>
> A real-time multiplayer quiz platform. A host runs a quiz in a room; players, spectators and a projector display connect over WebSockets; the server owns the clock, grading and scores.
>
> **Approach: data first.** The quiz file format, the runtime model and the wire protocol are defined and tested before any server or UI exists. Everything else is built on those contracts.

---

## Contents

1. Scope and decision log
2. Architecture principles
3. Tech stack
4. Repository layout
5. Packages and dependency rules
6. Data model (quiz file, runtime, database, views, protocol)
7. Game engine design
8. Roadmap by phase
9. Testing strategy
10. DevOps and scaling
11. Security and limits
12. Risks and open decisions

---

## 1. Scope and decision log

### 1.1 MVP (from the original spec)

- Create and join rooms by unique code; many concurrent rooms and players.
- WebSocket backend for real-time communication.
- Host dashboard: create quizzes, add questions, configure timers, start and end games.
- Questions shown simultaneously to all players with a synchronized countdown.
- Server-side answer validation; one submission per question per player.
- Scoring based on correctness and response time.
- Live leaderboard.
- Disconnect and reconnect without disrupting the game.

### 1.2 Decisions already made

| Area | Decision |
|---|---|
| Question types | `mcq`, `text`, `trueFalse`, `numeric`. No `unit` field on numeric. |
| Answer input | Players type or tap answers in the app (no verbal answers). |
| Segments | `everyone`, `buzzer`, `roundRobin`. A tie-break is a buzzer round flagged `tiebreak`. |
| Buzzer | Buzz first, then type within an answer window. |
| Round robin | Asked player answers, or the question moves to a random or selected player, or is cancelled. |
| Tie-break | First player to submit a **correct** answer wins (see 12: confirm). |
| Scoring | Per-question points, positive and negative. Speed modes: none, time decay, rank. Pass deltas for passed questions. Host can cancel a question for everyone. |
| Hints | Authored by the host, free, revealed by player vote (default 1/3 of eligible players, configurable). |
| Images | URL plus description text. |
| Quiz format | A versioned JSON file; export and import are two sides of the same feature. |
| Viewers | Four roles: host, player, spectator, display (projector). |
| Option shuffling | Per-player, deterministic, optional per question/round/quiz. |
| Teams / wagers | Not built. A team is one player on a shared device; wagers are handled by the host. |

### 1.3 Brownie points mapped to phases

| Brownie point | Phase |
|---|---|
| Question formats (multi-select, T/F, image) | Schema in 1; UI in 4–5 |
| Spectator mode | 5 |
| Real-time answered indicators and animations | 5, polished in 9 |
| Quiz history, stats, analytics | 6 |
| Host pause, resume, skip, kick | 7 |
| Private and public rooms with passwords | 7 |
| Redis and horizontal scaling | 8 |
| Dockerfile and docker-compose | Dev compose in 0, full in 8 |

### 1.4 Non-goals

Accounts and login (anonymous host identity for now), native mobile apps, voice answers, teams, wagers, payments.

---

## 2. Architecture principles

1. **The server is authoritative.** Clients are displays. The server owns the state machine, the clock, grading and scores.
2. **Data first.** `packages/schema` is the contract between every other part. If it is not in the schema, it does not cross a boundary.
3. **The engine is pure.** `(state, command, now) → { state, effects }`. No I/O, no `Date.now()`, no unseeded randomness. Time and randomness are injected, so scenarios are testable with a fake clock.
4. **Projection per viewer.** One function turns state into the view a given role may see. Nothing is filtered on the client.
5. **Public and private are split.** The part of a message that is identical for everyone is serialized and broadcast once. A tiny per-player overlay is sent separately.
6. **Identity is not the socket.** A player is a `playerId` bound to a token. Sockets come and go.
7. **Scores are a ledger.** Totals are derived from score events, never mutated. Cancel, undo and host corrections become voiding or adding events.
8. **Quiz definition is not a session.** A quiz is a reusable template. A session is one run of it, with a frozen snapshot.
9. **Stores sit behind interfaces.** In-memory first; Redis is a swap, not a rewrite.

---

## 3. Tech stack

Defaults, each swappable. Rationale in a line.

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere | Shared types across server, client and engine |
| Workspace | pnpm workspaces | Simple monorepo, no extra build orchestrator needed |
| Runtime | Current Node LTS | Event-loop model fits I/O-bound real-time work |
| HTTP | Fastify | Fast, typed, good plugin model |
| Realtime | Socket.IO | Rooms, acks, heartbeat, reconnect built in (decision in ADR-0001) |
| Validation | Zod | One definition gives runtime validation and static types |
| Database | PostgreSQL + Drizzle ORM | Durable quizzes, sessions, history; JSONB for the quiz file |
| Cache / scaling | Redis (ioredis) | Room registry, snapshots, optional pub/sub |
| Web | React + Vite + React Router + Zustand | Thin client driven by server snapshots |
| Styling | Tailwind CSS | Speed for several distinct screens |
| Tests | Vitest, Playwright (later) | Unit and scenario tests; browser e2e |
| Logging | pino | Structured, cheap |
| Containers | Docker, docker-compose | One-command local setup |

---

## 4. Repository layout

```
quizroom/
├── README.md
├── package.json                      # root scripts: dev, build, test, lint, typecheck
├── pnpm-workspace.yaml
├── tsconfig.base.json                # shared compiler options
├── tsconfig.json                     # root typecheck over backend packages (web has its own)
├── eslint.config.js                  # includes import-boundary rules (see section 5)
├── pnpm-lock.yaml                    # generated by pnpm; commit it, never hand-edit
├── .gitignore                        # node_modules, dist, .env, logs
├── .dockerignore                     # keeps node_modules and .git out of image builds
├── .env.example
├── .github/workflows/ci.yml
├── docker-compose.yml                # server + web + postgres + redis
├── docker-compose.dev.yml            # hot-reload overrides
├── docs/
│   ├── ROADMAP.md                    # this file
│   ├── quiz-format.md                # human docs for the JSON quiz format
│   ├── protocol.md                   # message catalog (mirrors schema/protocol)
│   └── adr/
│       ├── 0001-socketio-vs-ws.md
│       ├── 0002-pure-engine.md
│       ├── 0003-room-routing.md
│       └── 0004-host-identity.md
├── packages/
│   ├── schema/                       # @quizroom/schema — contracts, no logic beyond data
│   │   ├── package.json
│   │   ├── fixtures/                 # valid and invalid sample quizzes
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── ids.ts                # PlayerId, QuestionId, room code types
│   │   │   ├── quiz/
│   │   │   │   ├── quiz.ts           # Quiz, Round, Question unions
│   │   │   │   ├── settings.ts       # Settings, HintVoting, TurnConfig, BuzzConfig
│   │   │   │   ├── scoring.ts        # Scoring config shapes
│   │   │   │   ├── validate.ts       # cross-field rules (unique ids, correct ⊂ options)
│   │   │   │   ├── migrate.ts        # schemaVersion upgrades
│   │   │   │   ├── resolve.ts        # inheritance → ResolvedQuiz
│   │   │   │   └── io.ts             # exportQuiz / importQuiz
│   │   │   ├── session/
│   │   │   │   └── types.ts          # Session, QuestionRun, Attempt, LedgerEntry
│   │   │   ├── views/
│   │   │   │   ├── public.ts         # what players, spectators and display share
│   │   │   │   ├── private.ts        # per-player overlay
│   │   │   │   ├── host.ts           # full host view
│   │   │   │   └── reveal.ts         # reveal payload
│   │   │   └── protocol/
│   │   │       ├── client-messages.ts
│   │   │       ├── server-messages.ts
│   │   │       └── errors.ts
│   │   └── test/
│   └── engine/                       # @quizroom/engine — pure game logic, server-side only
│       ├── package.json
│       └── src/
│           ├── index.ts
│           ├── command.ts            # Command and Effect types
│           ├── reduce.ts             # (state, command, now) → { state, effects }
│           ├── phases.ts             # session and question phase transitions
│           ├── segments/
│           │   ├── everyone.ts
│           │   ├── buzzer.ts
│           │   └── roundRobin.ts
│           ├── grading/
│           │   ├── index.ts
│           │   ├── mcq.ts
│           │   ├── trueFalse.ts
│           │   ├── numeric.ts
│           │   ├── text.ts
│           │   └── normalize.ts
│           ├── scoring/
│           │   ├── points.ts         # base, speed, pass-delta calculation
│           │   ├── ledger.ts         # append, void, derive totals
│           │   └── leaderboard.ts    # ranking and ties
│           ├── hints.ts              # vote threshold and reveal
│           ├── shuffle.ts            # seeded PRNG, option order
│           ├── tiebreak.ts           # detect ties, eligibility set
│           ├── project.ts            # state → views per viewer
│           └── test/
│               ├── helpers/fakeClock.ts
│               └── scenarios/        # whole-game scripted scenarios
├── apps/
│   ├── server/
│   │   ├── package.json                  # deps: fastify, socket.io, drizzle-orm, ioredis, pino, zod
│   │   ├── Dockerfile
│   │   ├── drizzle.config.ts
│   │   └── src/
│   │       ├── main.ts
│   │       ├── config.ts             # env parsing
│   │       ├── http/
│   │       │   ├── routes/           # quizzes.ts, rooms.ts, sessions.ts, health.ts
│   │       │   └── plugins/          # hostAuth.ts
│   │       ├── realtime/
│   │       │   ├── gateway.ts        # Socket.IO server setup
│   │       │   ├── handlers/         # join.ts, answer.ts, host.ts, hints.ts
│   │       │   ├── channels.ts       # public / host / per-player channels
│   │       │   ├── rateLimit.ts
│   │       │   └── timeSync.ts
│   │       ├── rooms/
│   │       │   ├── RoomManager.ts    # lifecycle, lookup, cleanup
│   │       │   ├── Room.ts           # command queue + engine + effect runner
│   │       │   ├── roomCode.ts
│   │       │   └── scheduler.ts      # timers → timer.fired commands
│   │       ├── effects/
│   │       │   └── runEffects.ts     # broadcast, sendTo, schedule, persist
│   │       ├── store/
│   │       │   ├── types.ts          # RoomStore, Registry interfaces
│   │       │   ├── memory/
│   │       │   └── redis/
│   │       ├── db/
│   │       │   ├── schema.ts         # Drizzle tables
│   │       │   ├── migrations/
│   │       │   └── repos/            # quizzes, sessions, ledger, hosts
│   │       └── observability/        # logger.ts, metrics.ts
│   └── web/
│       ├── package.json                  # deps: react, vite, zustand, socket.io-client
│       ├── tsconfig.json                 # DOM + JSX settings, separate from the root one
│       ├── Dockerfile
│       ├── index.html
│       ├── vite.config.ts
│       └── src/
│           ├── main.tsx
│           ├── routes/
│           │   ├── Landing.tsx               # join by code, or go host
│           │   ├── play/                     # /play/:code
│           │   ├── watch/                    # /watch/:code (spectator)
│           │   ├── display/                  # /display/:code (projector)
│           │   └── host/                     # dashboard, editor, control panel, history
│           ├── net/
│           │   ├── socket.ts
│           │   ├── clock.ts                  # offset estimation, countdown helper
│           │   ├── store.ts                  # Zustand store fed by server messages
│           │   └── reconnect.ts
│           ├── components/
│           │   ├── question/                 # one input component per question type
│           │   ├── leaderboard/
│           │   ├── timer/
│           │   └── editor/                   # quiz editor forms
│           └── lib/                          # formatting, number parsing
├── infra/
│   └── nginx/nginx.conf                      # room-code hash routing (phase 8)
└── scripts/
    ├── simulate-game.ts                      # bot clients for e2e and demos
    └── loadtest.ts
```

---

## 5. Packages and dependency rules

| Package | Responsibility | May depend on |
|---|---|---|
| `@quizroom/schema` | Quiz file format, runtime types, views, protocol, validation, inheritance resolution, import/export | `zod` only |
| `@quizroom/engine` | Grading, scoring, state machine, hints, shuffle, projection | `schema` |
| `apps/server` | Transport, rooms, timers, persistence, HTTP API | `schema`, `engine` |
| `apps/web` | UI, socket client, client store | `schema` only |

Rules, enforced by lint (`no-restricted-imports`) or dependency-cruiser in CI:

- `web` never imports `engine`. Grading and correct answers never ship to browsers.
- `engine` never imports Node built-ins, `Date`, or `Math.random`. Clock and RNG come in as arguments.
- `schema` has no logic that depends on session state. It only describes and validates data.
- Only `server/db/repos` talks to Postgres; only `server/store/redis` talks to Redis.

---

## 6. Data model

Five layers, each with one job:

1. **Quiz file** (the reusable template; also the import/export format)
2. **Runtime model** (one live session)
3. **Database** (what is persisted)
4. **Views** (what each viewer is allowed to see)
5. **Protocol** (messages that carry views and commands)

### 6.1 Quiz file (the format)

Everything a host authors lives here, and nothing about a running game. Types are expressed in TypeScript for readability; the source of truth is the Zod schema in `packages/schema/src/quiz/`.

```ts
export type Quiz = {
  schemaVersion: 1;
  title: string;
  description?: string;
  language?: string;                 // BCP-47, informational
  defaults?: Settings;               // quiz-level defaults
  rounds: Round[];                   // at least one
};

export type Settings = {
  timeLimitSec?: number;             // per question; per turn in roundRobin; buzzer window in buzzer
  shuffleOptions?: boolean;          // per-player option order
  scoring?: Scoring;
  hintVoting?: { ratio?: number; minVotes?: number };
};

export type Scoring = {
  correct?: number;                  // default 10
  incorrect?: number;                // default 0, usually <= 0
  noAnswer?: number;                 // default 0
  speed?:                            // tagged union: replaced wholesale on override
    | { mode: "none" }
    | { mode: "timeDecay"; minFraction: number }                 // 0..1, share of points at the deadline
    | { mode: "rank"; multipliers: number[]; rest: number };     // 1st, 2nd, ... then everyone else
  onPass?: {                         // roundRobin only
    correctDelta: number;            // added to `correct` per pass (usually negative)
    incorrectDelta: number;          // added to `incorrect` per pass (usually positive, softens penalty)
    minCorrect?: number;             // floor for the reward
    maxIncorrect?: number;           // ceiling for the penalty (usually 0)
  };
};

type RoundBase = {
  id: string;
  title: string;
  tiebreak?: boolean;                // played only when a tie needs breaking
  defaults?: Settings;
  questions: Question[];
};

export type Round =
  | (RoundBase & { segment: "everyone"; closeWhenAllAnswered?: boolean })   // default true
  | (RoundBase & { segment: "buzzer"; buzz: BuzzConfig })
  | (RoundBase & { segment: "roundRobin"; turn: TurnConfig });

export type BuzzConfig = {
  answerWindowSec: number;           // time to type once you have buzzed
  lockoutAfterWrong: boolean;        // default true
};

export type TurnConfig = {
  order: "sequential" | "random";
  passTo: ("random" | "selected")[]; // who the asked player may hand the question to
  allowCancel: boolean;              // pass menu offers "cancel question"
  maxPasses: number;
  onAllPassed: "reveal" | "cancel";
  onWrong: "pass" | "close";         // default "pass"
};

export type Prompt = {
  text: string;
  image?: { url: string; description: string };   // description doubles as alt text
};

type QuestionBase = {
  id: string;
  prompt: Prompt;
  hints?: string[];                  // ordered; each revealed by its own vote
  settings?: Settings;               // question-level overrides
};

export type Question =
  | (QuestionBase & {
      type: "mcq";
      options: { id: string; text: string; pinned?: boolean }[];   // pinned = never shuffled ("All of the above")
      correct: string[];             // option ids; length > 1 means multi-select
    })
  | (QuestionBase & { type: "trueFalse"; correct: boolean })
  | (QuestionBase & {
      type: "text";
      accepted: string[];            // first entry is the display answer at reveal
      match?: {                      // all default to true
        ignoreCase?: boolean;
        ignoreWhitespace?: boolean;
        ignorePunctuation?: boolean;
        ignoreArticles?: boolean;
      };
      judge?: "auto" | "host";       // default "auto"
    })
  | (QuestionBase & {
      type: "numeric";
      correct: number;               // canonical number, never a locale string
      tolerance?: { mode: "absolute" | "percent"; value: number };    // default: exact
    });
```

**Validation rules** (in `validate.ts`, beyond what the types express):

- All `id`s are unique within the file.
- MCQ: at least 2 options, at least 1 correct, every `correct` id exists in `options`.
- `text`: at least 1 accepted answer, none empty after normalization.
- `numeric`: `tolerance.value >= 0`; `correct` is finite.
- `rank` multipliers: non-empty, each in `[0, 1]`, non-increasing.
- `timeLimitSec`, `answerWindowSec`, `maxPasses` are positive integers within sane caps.
- `hintVoting.ratio` in `(0, 1]`; `minVotes >= 1`.
- Image `url` must be `https`; `description` is required and non-empty.
- A `tiebreak` round must use the `buzzer` segment.
- Size caps: total file size, number of rounds and questions, string lengths. Import is untrusted input.

**Versioning.** `schemaVersion` is mandatory. `migrate.ts` upgrades older files to the current shape on import, so old exports keep working. Unknown question types or fields fail with a clear JSON path.

**Example file**

```json
{
  "schemaVersion": 1,
  "title": "Friday Night Quiz",
  "defaults": {
    "timeLimitSec": 20,
    "shuffleOptions": true,
    "scoring": { "correct": 10, "incorrect": 0, "noAnswer": 0, "speed": { "mode": "none" } },
    "hintVoting": { "ratio": 0.33, "minVotes": 2 }
  },
  "rounds": [
    {
      "id": "r1", "title": "Warm-up", "segment": "everyone",
      "defaults": { "scoring": { "speed": { "mode": "rank", "multipliers": [1, 0.8, 0.6], "rest": 0.5 } } },
      "questions": [
        {
          "id": "q1", "type": "mcq",
          "prompt": { "text": "Which planet is the largest?" },
          "options": [{ "id": "a", "text": "Mars" }, { "id": "b", "text": "Jupiter" }, { "id": "c", "text": "None of the above", "pinned": true }],
          "correct": ["b"],
          "hints": ["It has a famous storm."]
        }
      ]
    },
    {
      "id": "r2", "title": "Pass it on", "segment": "roundRobin",
      "turn": { "order": "sequential", "passTo": ["random", "selected"], "allowCancel": true, "maxPasses": 2, "onAllPassed": "reveal", "onWrong": "pass" },
      "defaults": {
        "scoring": { "correct": 10, "incorrect": -5, "onPass": { "correctDelta": -3, "incorrectDelta": 2, "minCorrect": 1, "maxIncorrect": 0 } }
      },
      "questions": [
        {
          "id": "q2", "type": "numeric",
          "prompt": { "text": "Speed of light in km/s?", "image": { "url": "https://example.com/light.png", "description": "A beam of light" } },
          "correct": 299792, "tolerance": { "mode": "percent", "value": 1 }
        }
      ]
    },
    {
      "id": "tb", "title": "Tie-break", "segment": "buzzer", "tiebreak": true,
      "buzz": { "answerWindowSec": 10, "lockoutAfterWrong": true },
      "questions": [
        { "id": "q3", "type": "trueFalse", "prompt": { "text": "Sound travels faster in water than in air." }, "correct": true }
      ]
    }
  ]
}
```

Changes since the earlier sketch: `unit` removed from numeric; `hints` defaults renamed `hintVoting` (so it no longer collides with a question's `hints` array); added `shuffleOptions`, `pinned` and `onWrong` on round-robin turns. There is no `rules` block: totals are never floored.

### 6.2 Inheritance resolution

`resolve(quiz) → ResolvedQuiz` produces a copy in which every question carries fully resolved `settings`. The engine only ever sees `ResolvedQuiz`; the session stores that frozen copy.

Layer order, lowest to highest priority:

1. Built-in constants: `timeLimitSec 20`, `shuffleOptions false`, `correct 10`, `incorrect 0`, `noAnswer 0`, `speed none`, `hintVoting { ratio 0.33, minVotes 2 }`
2. `quiz.defaults`
3. `round.defaults`
4. `question.settings`

Merge rules:

- Plain objects merge field by field.
- Arrays replace wholesale (for example `multipliers`).
- Tagged unions replace wholesale (`speed` cannot be half-overridden).
- Export preserves inheritance as authored; an optional `flatten` option produces fully resolved output.

### 6.3 Runtime model (one live session)

The schema package's `Session`, `PlayerState`, `QuestionRun`, `Attempt`, and `LedgerEntry` types are the runtime contract. The engine uses these same names and shapes; database column names are mapped separately in the persistence layer.

```ts
export interface Session {
  id: SessionId;
  roomCode: string;
  phase: "lobby" | "running" | "paused" | "ended";
  quiz: ResolvedQuiz;
  players: Record<PlayerId, PlayerState>;
  currentRoundIndex: number;
  currentQuestionIndex: number;
  questionRun: QuestionRun | null;
  ledger: LedgerEntry[];
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  revision: number;
  tieBreakEligiblePlayerIds?: PlayerId[] | null;
  pauseStartedAt?: number | null;
  kickedPlayerIds?: PlayerId[];
  tieBreakStalemate?: boolean;
  winnerPlayerId?: PlayerId | null;
}

export interface PlayerState {
  id: PlayerId;
  displayName: string;
  connected: boolean;
  joinedAt: number;
  lastSeenAt: number;
}

export interface Attempt {
  playerId: PlayerId;
  submittedAt: number;
  answer: string | string[] | boolean | number;
  result: "correct" | "incorrect" | "pending";
  elapsedMs: number;
  points?: number;
}

export interface LedgerEntry {
  id: string;
  playerId: PlayerId;
  questionId: QuestionId | null;
  attemptId?: string;
  kind: "award" | "void" | "adjustment";
  points: number;
  voidsEntryId?: string;
  reason?: string;
  createdAt: number;
  createdBy: "engine" | "host";
  voided: boolean;
}
```

`QuestionRun` tracks lifecycle phase, segment phase, per-player attempts, eligibility, buzzer/turn state, hint votes, and timing. Its concrete fields are defined in `packages/schema/src/session/types.ts` so the engine, host projection, and schema do not maintain separate variants. Leaderboard total = the plain sum of non-voided ledger entries per player. There is no floor: a total can go negative.

The host projection includes tie-break stalemate, eligible player IDs, winner, and whether the host can resolve the tie. Host identity tokens remain in the transport/authentication layer and are not stored in `PlayerState`.

### 6.4 Database (Postgres)

The quiz file is stored as validated JSONB instead of being normalized into question tables. The file format is the model.

| Table | Key columns | Notes |
|---|---|---|
| `hosts` | `id`, `token_hash`, `created_at` | Anonymous host identity for now (ADR-0004) |
| `quizzes` | `id`, `host_id`, `title`, `schema_version`, `definition jsonb`, `created_at`, `updated_at` | Definition validated by Zod on every write |
| `sessions` | `id`, `quiz_id`, `host_id`, `room_code`, `quiz_snapshot jsonb`, `status`, `started_at`, `ended_at` | Snapshot is frozen, so later quiz edits never alter history |
| `session_players` | `id`, `session_id`, `name`, `joined_at`, `final_score`, `final_rank` | One row per player per session |
| `attempts` | `id`, `session_id`, `player_id`, `question_id`, `answer jsonb`, `elapsed_ms`, `pass_depth`, `verdict`, `received_at` | Written at question close, not on the hot path |
| `ledger_entries` | `id`, `session_id`, `player_id`, `question_id`, `attempt_id`, `kind`, `points`, `reason`, `voided`, `at` | Source of truth for scores and analytics |

Live game state stays in memory (and Redis snapshots in phase 8). It is not written per answer. Attempts and ledger entries are buffered and flushed when a question closes and when the game ends.

### 6.5 Views (what each viewer may see)

**Viewer roles:** `host`, `player`, `spectator`, `display`. `spectator` and `display` share the same projection; `display` only differs in layout (and the lobby join code and QR).

| Field | Host | Player | Spectator / Display |
|---|---|---|---|
| Prompt, image, options | yes | yes | yes |
| Points at stake (correct / incorrect) | yes | yes | yes |
| Correct answer | yes | at reveal | at reveal |
| Accepted answers, tolerance, match rules, judge mode | yes | never | never |
| Revealed hints | yes | yes | yes |
| Unrevealed hint text | yes | never | never |
| Hint vote progress | yes | yes | count only |
| Who has answered (names only) | yes | yes | yes |
| What others answered | live | at reveal (aggregate for MCQ) | at reveal |
| Own submission and result | n/a | yes | n/a |

Rules that exist to prevent leaks:

- Tolerance never leaves the server (it narrows the answer).
- Spectators and display do not see actual answers before reveal, since someone could relay them.
- In buzzer and round-robin the outcome of each attempt is public immediately; in everyone-answers rounds results are held until the question closes.

**Public message** (identical for players, spectators and display, broadcast once):

```json
{
  "type": "question.open",
  "seq": 42,
  "serverTime": 1764850000000,
  "question": {
    "id": "q1", "index": 3, "total": 12, "kind": "mcq", "multiple": false,
    "prompt": { "text": "Which planet is the largest?", "image": null },
    "options": [{ "id": "a", "text": "Mars" }, { "id": "b", "text": "Jupiter" }, { "id": "c", "text": "None of the above", "pinned": true }],
    "input": null
  },
  "timing": { "opensAt": 1764850003000, "closesAt": 1764850023000 },
  "stakes": { "correct": 10, "incorrect": -5 },
  "hints": { "total": 2, "revealed": [], "votes": 0, "needed": 3 },
  "segment": { "kind": "everyone" }
}
```

`multiple` is derived (`correct.length > 1`). `input` carries constraints for `text` (for example `maxLength`). `pinned` is sent so clients can honor it when ordering.

**Private overlay** (sent to one player):

```json
{
  "type": "me.state",
  "questionId": "q1",
  "canAnswer": true,
  "submitted": false,
  "canVoteHint": true,
  "optionOrder": ["b", "a", "c"]
}
```

**Option shuffling.** The public message carries the options once. When shuffling is on, `optionOrder` in the private overlay gives that player's order. The order is deterministic: seeded from `hash(sessionId, questionId, playerId)`, so a reconnecting player always sees the same order. Pinned options keep their original positions. The display screen always shows the authored order.

**Host views.** The host receives `host.question` (the question with answers, accepted list, tolerance, all hints) and a live stream of attempts, plus judge requests for `judge: "host"` text answers.

### 6.6 Protocol

The message inventory below is the planned transport protocol. The implemented Zod envelope names and payloads are documented in [`docs/protocol.md`](./protocol.md); keep that document aligned with `packages/schema/src/protocol/client-messages.ts` and `server-messages.ts`. Implemented client actions include round-robin pass/cancel, forced hint reveal, score adjustment, and tie-break resolution.

Message naming is `domain.action`. Every server message carries `seq` and `serverTime`. Clients include `questionId` on anything question-scoped so stale messages are rejected rather than misapplied.

**Channels (Socket.IO rooms):** `room:{code}:public` (players, spectators, display), `room:{code}:host`, and `player:{id}` for private messages.

**Client to server**

| Message | Payload | Who |
|---|---|---|
| `room.join` | `{ code, role, name?, token?, password?, displayToken? }` | any |
| `time.sync` | `{ t0 }` | any |
| `answer.submit` | `{ questionId, answer }` | player |
| `buzz` | `{ questionId }` | player |
| `turn.pass` | `{ questionId, to: "random" \| { playerId } \| "cancel" }` | player (turn holder) |
| `hint.vote` | `{ questionId }` | player |
| `host.claim` | `{ hostToken }` | host |
| `game.start` | `{}` | host |
| `question.next` | `{}` | host |
| `question.reveal` | `{}` | host (close early and reveal) |
| `question.skip` | `{}` | host |
| `question.cancel` | `{}` | host (voids points for the question) |
| `hint.reveal` | `{ questionId }` | host (force-reveal next hint) |
| `judge.decide` | `{ attemptId, correct }` | host |
| `score.adjust` | `{ playerId, points, reason }` | host |
| `game.pause` / `game.resume` / `game.end` | `{}` | host |
| `player.kick` | `{ playerId }` | host |

`answer` by question type: `{ optionIds: string[] }`, `{ text: string }`, `{ value: number | string }` (numeric accepts a string and the server normalizes decimal separators), `{ value: boolean }`.

**Server to client**

| Message | Channel | Purpose |
|---|---|---|
| `room.snapshot` | private / host | Full projected state on join and resync |
| `presence.update` | public | Names, online flags, counts |
| `question.open` | public | Question content, timing, stakes |
| `me.state` | private | canAnswer, submitted, optionOrder |
| `segment.update` | public | Buzzer or turn state changes |
| `answer.ack` | private | Accepted, or rejected with a reason |
| `attempt.resolved` | public | Outcome of an attempt (buzzer and round-robin) |
| `hint.votes` / `hint.revealed` | public | Vote progress; revealed hint text |
| `question.closed` | public | Answers locked |
| `question.reveal` | public | Correct answer, MCQ distribution, point deltas |
| `leaderboard.update` | public | Ranked totals (top N plus own rank for players) |
| `game.state` | public | `running`, `paused` (with `remainingMs`), `ended` |
| `host.question` / `host.attempts` / `host.judge` | host | Full host data and judging queue |
| `error` | private | `{ code, message, ref? }` |

Leaderboard updates are throttled and batched under load.

**Error codes:** `ROOM_NOT_FOUND`, `ROOM_FULL`, `BAD_PASSWORD`, `NAME_TAKEN`, `KICKED`, `NOT_HOST`, `WRONG_PHASE`, `STALE_QUESTION`, `ALREADY_ANSWERED`, `NOT_YOUR_TURN`, `LOCKED_OUT`, `TOO_LATE`, `INVALID_ANSWER`, `RATE_LIMITED`.

**Reconnect.** A client reconnects with its token and last `seq`. The server rebinds the new socket to the same player and sends `room.snapshot` (the projection of current state). No event replay is needed.

### 6.7 HTTP API

| Method and path | Purpose |
|---|---|
| `POST /api/hosts` | Create an anonymous host identity, returns a host token |
| `GET /api/quizzes` · `POST /api/quizzes` | List and create quizzes (body validated against the schema) |
| `GET /api/quizzes/:id` · `PUT` · `DELETE` | Read, update, delete |
| `POST /api/quizzes/import` | Validate and import a quiz file |
| `GET /api/quizzes/:id/export?flatten=` | Export the quiz file |
| `POST /api/rooms` | Create a room from a quiz; returns code, host token, display URL |
| `GET /api/rooms/:code` | Pre-join check (exists, joinable, needs password) |
| `GET /api/rooms` | Public room listing (phase 7) |
| `GET /api/sessions` · `GET /api/sessions/:id` | History and results (phase 6) |
| `GET /healthz` | Liveness and readiness |

---

## 7. Game engine design

### 7.1 Command and effect model

```ts
reduce(session: Session, command: Command, now: number): { session: Session; effects: Effect[] }
```

- **Commands** come from players, the host, or timers: `join`, `answer.submit`, `buzz`, `turn.pass`, `hint.vote`, `game.start`, `question.next`, `question.cancel`, `judge.decide`, `timer.fired`, and so on.
- **Effects** are descriptions of side effects: `broadcast`, `sendTo`, `scheduleTimer`, `cancelTimer`, `persist`, `log`. The server executes them; the engine never does.
- Each `Room` on the server runs a **serial command queue**. Commands are applied one at a time, which removes answer-at-the-deadline races by construction.
- Timers live in the server's scheduler. The engine emits `scheduleTimer({ id, at })`; when it fires, the server feeds back `timer.fired`.

### 7.2 Phases

**Session:** `lobby → running ⇄ paused → ended`.

**Question run:** `preparing → open → closed → revealed`, with `cancelled` reachable from `preparing`, `open` or `closed`.

- `preparing`: content is sent early so images load; no answers are accepted. This keeps image-loading time from silently costing some players answer time.
- `open`: the segment machine decides who may answer.
- `closed`: answers are locked; host-judged answers may still be pending.
- `revealed`: correct answer, deltas and leaderboard are shown.
- `cancelled`: all ledger entries for the question are voided; late attempts are dropped.

### 7.3 Segment machines

**`everyone`**
Every eligible player may submit once. Server-side check-and-set on the question's answered set rejects duplicates. The question closes at the deadline, or earlier when everyone eligible has answered (`closeWhenAllAnswered`). Results are held until close.

**`buzzer`**
`open` (buzz) → `claimed` (one player, with an answer window) → resolved. A correct answer resolves and closes. A wrong answer or window timeout applies the penalty, adds the player to `lockedOut` (if `lockoutAfterWrong`) and reopens the buzzer for the others while time and eligible players remain. Buzz order is the server's arrival order; near-simultaneous buzzes inside a short window are resolved randomly using the injected RNG. Early buzzes before `open` are ignored.

**`roundRobin`**
A turn is assigned (`sequential` or `random`, skipping offline and already-served players). The turn holder may:

- answer: correct scores at the current pass depth; wrong applies the penalty and, with `onWrong: "pass"`, moves the question on;
- pass to a random or selected eligible player (only players who have not had the question);
- cancel the question, if `allowCancel`.

A turn timeout counts as a pass. An offline turn holder is auto-passed. When `maxPasses` is exhausted or nobody is left, `onAllPassed` runs (`reveal` or `cancel`).

**Tie-break**
A round flagged `tiebreak` uses the buzzer machine, with eligibility restricted to the tied players; everyone else is a spectator for it. First correct answer wins and ends the game. If every eligible player is locked out, the next tie-break question is used; if none remain, the host decides.

### 7.4 Grading

| Type | Rule |
|---|---|
| `mcq` | Exact set equality between submitted ids and `correct` |
| `trueFalse` | Boolean equality |
| `numeric` | Normalize decimal separator (`3,5` → `3.5`), parse, compare with `tolerance` (absolute or percent); exact if none |
| `text` | Normalize per `match` (case, whitespace, punctuation, leading articles) and test membership in `accepted`. If `judge: "host"`, the attempt stays `pending` until `judge.decide` |

The host can override any verdict. An override voids the old ledger entries and writes new ones.

### 7.5 Scoring

All points are derived at close (or at resolution in buzzer and round-robin) and written to the ledger.

- **Base:** `correct`, `incorrect`, `noAnswer` from the resolved settings.
- **Speed applies to correct answers only**, never to penalties:
  - `none`: factor 1.
  - `timeDecay`: `factor = 1 − (1 − minFraction) × (elapsedMs / durationMs)`, clamped to `[minFraction, 1]`.
  - `rank`: `factor = multipliers[rank − 1] ?? rest`, where rank is the order among correct answers.
- **Pass depth `d`** (round-robin):
  - `correct_d = max(minCorrect, correct + d × correctDelta)`
  - `incorrect_d = min(maxIncorrect, incorrect + d × incorrectDelta)`
- Points are rounded to integers at the end.
- **Cancel** voids every ledger entry for the question. **Host adjust** appends an `adjust` entry.

### 7.6 Hints

- `eligible` = online players who can still answer this question. Everyone-answers: those who have not answered. Buzzer: players not locked out. Round-robin: the turn holder only.
- `needed = min(eligible, max(minVotes, ceil(ratio × eligible)))`. The outer `min` prevents the threshold being unreachable when only one player can vote (round-robin).
- One vote per player per hint; votes reset when a hint is revealed. Each hint needs its own vote.
- Threshold is recomputed as players answer or disconnect, but a threshold already met is not revoked.
- Revealing a hint does not change the timer. The host can force-reveal.
- Hints are broadcast to all viewers at the same moment, from the server.

### 7.7 Presence, disconnects and pause

- A disconnected player stays in the room, flagged offline, with score and answered state intact. Reconnecting with the token rebinds the socket and sends a snapshot.
- Duplicate tabs for the same player replace the older socket.
- **Host disconnect:** after a short grace period the session auto-pauses. The host reclaims control with the host token. A co-host role is out of scope.
- **Pause:** timers freeze; the engine stores `remainingMs` and resumes by rescheduling. Answers are rejected while paused.
- **Kick:** marks the player `kicked`, voids nothing by default, and blocks rejoin with that token.

### 7.8 Timing

- The server broadcasts `opensAt` and `closesAt` as server epoch times; clients estimate offset with `time.sync` and render their own countdown. The server closes the question on its own clock, with a small grace window for in-flight answers.
- Elapsed time for scoring is measured from the server's receive time, never from client claims.
- Room codes are 6 characters from an unambiguous alphabet (no `0/O`, `1/I`), checked for uniqueness against active rooms.

---

## 8. Roadmap by phase

Order is deliberate: contracts, then pure logic, then the server, then UI, then everything else. **The original MVP is complete at the end of Phase 4.** Each phase has an exit criterion; do not start the next phase before it is met.

### Phase 0 — Foundations

- pnpm workspace, `tsconfig.base.json`, ESLint with import-boundary rules, Vitest, CI (typecheck, lint, test).
- `docker-compose.dev.yml` with Postgres and Redis for local development.
- ADR-0001 (Socket.IO vs raw `ws`), ADR-0002 (pure engine), ADR-0004 (host identity). Short, decisions only.

**Exit:** `pnpm test` and CI pass on an empty skeleton; dev containers start.

### Phase 1 — Data contracts (`packages/schema`)

- Zod schemas and types for the quiz file, settings, scoring, questions and answers (section 6.1).
- `validate.ts` cross-field rules; `migrate.ts` with the version scaffold; `resolve.ts` inheritance (6.2); `io.ts` export and import including `flatten`.
- Runtime types (`session/types.ts`), view types (`views/*`), protocol messages and error codes (`protocol/*`).
- `fixtures/` with valid and deliberately invalid quizzes covering every question type and segment.
- `docs/quiz-format.md` generated or hand-maintained alongside.

**Exit:** every fixture validates or fails with the expected JSON path; `export → import → export` is byte-stable; `resolve` has table-driven tests for every merge rule; invalid files never throw uncaught errors.

### Phase 2 — Pure engine (`packages/engine`)

Build in this order, each with scenario tests on the fake clock:

1. `grading/` for all four types, including the numeric separator and text normalization cases.
2. `scoring/` ledger, points (base, speed, pass deltas), leaderboard and ties.
3. `shuffle.ts` and `hints.ts` (including the `min(eligible, …)` threshold).
4. `reduce.ts` with the `everyone` segment end to end (join → start → open → answers → close → reveal → next).
5. `buzzer` segment, then `roundRobin`, then `tiebreak`.
6. `project.ts` for all four viewer roles; snapshot tests assert that player and spectator views never contain answer fields.
7. Pause, resume, cancel, kick, host judge and host adjust.

**Exit:** scripted whole-game scenarios pass for each segment; a property test shows totals equal the sum of non-voided ledger entries after any command sequence; no player-facing projection contains `correct`, `accepted`, `tolerance` or unrevealed hints.

### Phase 3 — Server core (`apps/server`)

- Config, logger, Fastify, Socket.IO gateway, channels (`public`, `host`, `player:{id}`).
- `Room` actor (serial queue + engine + effect runner), `RoomManager`, room codes, scheduler, in-memory store behind `RoomStore`.
- Handlers for join and rejoin by token, answer, buzz, pass, hint vote, and all host commands.
- Time sync, rate limiting, input size limits.
- Postgres via Drizzle for hosts and quizzes; REST endpoints for quiz CRUD, import and export; `POST /api/rooms`.
- `scripts/simulate-game.ts`: bot clients that play a full game.

**Exit:** 50 bots play a full `everyone` game against one server with correct scores; killing and reconnecting bots mid-question does not disturb the game; two concurrent rooms stay isolated.

### Phase 4 — Web client MVP (`apps/web`)

- Net layer: socket, reconnect with token and `seq`, clock offset, Zustand store fed by server messages. The store applies snapshots and events only; it holds no game rules.
- **Player:** join by code, lobby, question screens per type, countdown, ack and waiting states, reveal, leaderboard.
- **Host:** quiz list, quiz editor (rounds, questions, settings), import and export, create room, control panel (start, next, reveal, end, live answered count).
- **Spectator:** read-only view.

**Exit:** the original MVP list in section 1.1 is playable by real people on phones and a laptop, including a refresh mid-question.

### Phase 5 — Full segments and presentation

- Buzzer and round-robin UI, tie-break flow, pass menu (random, selected, cancel).
- Host judging queue for `judge: "host"` answers; host verdict override.
- Hint voting UI and host force-reveal.
- Option shuffling with pinned options.
- **Projector display** at `/display/:code`: large question, timer, join code and QR in the lobby, big leaderboard, no controls.
- Multi-select MCQ UI; image rendering with the description fallback; answered indicators.

**Exit:** a mixed quiz (everyone round, round-robin round, buzzer tie-break) can be run end to end with a display screen attached.

### Phase 6 — Persistence, history and analytics

- Flush attempts and ledger at question close and game end; write `sessions` and `session_players` with the frozen snapshot.
- History pages for hosts; per-question stats (percent correct, average response time, option distribution); per-player stats.
- Resume-after-crash is not promised here; it comes with Redis in Phase 8.

**Exit:** a finished game is fully reconstructable from the database, and editing the quiz afterwards does not change its history.

### Phase 7 — Host controls and room access

- Pause, resume, skip, kick; manual score adjustment UI; host-disconnect auto-pause and reclaim.
- Private and public rooms; password check; public room listing; room capacity limits.

**Exit:** every host control has a scenario test and a UI path; wrong-password and kicked-player cases return the right error codes.

### Phase 8 — Scale and operations

- Redis: room-code registry, room snapshots for restore after an instance restart, and the `redis/` store implementation.
- Room routing: consistent hashing by room code at the proxy (`infra/nginx/nginx.conf`, `hash $arg_room consistent`), so every connection for a room lands on the same instance. Socket.IO Redis adapter as a safety net (ADR-0003).
- Full `docker-compose.yml`: server (multiple replicas), web, Postgres, Redis, proxy; one command to start.
- `scripts/loadtest.ts`; metrics endpoint; structured logs with room code and seq.

**Exit:** `docker compose up` yields a working system; two server replicas serve different rooms; restarting a replica restores its rooms from Redis; a load test with several hundred simulated players in one room stays within agreed latency.

### Phase 9 — Polish

- Answered-indicator animations, leaderboard transitions, sound cues (optional).
- Accessibility: keyboard use, screen reader labels from image descriptions, contrast.
- Mobile layout pass; locale-friendly numeric input.
- Error and empty states; copy and onboarding text.

**Exit:** a usability pass with a few real hosts and players with no blocking issues.

---

## 9. Testing strategy

| Level | What | Tooling |
|---|---|---|
| Schema | Fixtures valid and invalid, round-trip stability, migration, resolve tables | Vitest |
| Engine | Whole-game scenarios per segment on a fake clock, property tests for the ledger, projection leak tests | Vitest |
| Server integration | Real Socket.IO clients against an in-process server; reconnect, kick, host disconnect, rate limit | Vitest + `socket.io-client` |
| Simulation | Bot games with scripted behavior (late answers, disconnects, duplicate submits) | `scripts/simulate-game.ts` |
| Browser e2e | Host plus several players plus display, refresh mid-question | Playwright (from Phase 5) |
| Load | Many players in one room; many rooms | `scripts/loadtest.ts` (Phase 8) |

Two tests are non-negotiable because they protect the core promises:

1. **No-leak test:** for every state in every scenario, serialize the player, spectator and display projections and assert they contain no answer fields.
2. **Ledger invariant:** for any command sequence, leaderboard totals equal the sum of non-voided entries.

---

## 10. DevOps and scaling

**Compose services:** `web` (static build behind a proxy), `server` (one or more replicas), `postgres`, `redis`, `proxy`. Environment variables are listed in `.env.example` (ports, database URL, Redis URL, allowed origins, room limits, rate limits).

**Dockerfiles:** multi-stage builds (install, build, slim runtime) for `apps/server` and `apps/web`; run as a non-root user; healthcheck against `/healthz`.

**Scaling model.** A room lives on exactly one instance, so its engine state needs no distributed locking.

- The client knows the room code before connecting, so the proxy hashes on it and routes consistently.
- Redis holds the room-code registry (uniqueness across instances), periodic room snapshots (restore after restart), and the Socket.IO adapter as a fallback for cross-instance emits.
- Postgres is never on the answer hot path.

**Observability:** pino logs including room code, player id and `seq`; a metrics endpoint (active rooms, connected sockets, answer latency, queue depth per room).

---

## 11. Security and limits

- **Tokens:** player, host and display tokens are random, high-entropy, stored hashed, and never placed in URLs that get logged (use headers or the socket handshake where possible).
- **Authorization:** every host command checks the host token; the server never trusts a client-claimed role.
- **Validation:** every inbound message is parsed with Zod. Unknown fields are rejected. Imported quizzes are validated with size and count caps.
- **Rate limiting:** per socket and per IP on join, answer and buzz.
- **Names:** length-limited, trimmed, uniqueness enforced per room.
- **Images:** only `https` URLs; no proxying in the MVP. External images can leak viewer IPs to the image host and may break (link rot); the required description is the fallback. A strict CSP limits where images may load from if this becomes a concern.
- **Answers never leave the server** except through the projections in 6.5, which are leak-tested.
- **Room limits:** maximum players, spectators, rounds, questions and message sizes, all configurable.

---

## 12. Risks and open decisions

### Decisions (approved 2026-12-05)

| # | Decision | Chosen |
|---|---|---|
| 1 | Tie-break rule: first *submission* or first *correct* submission | First **correct**, with wrong answers locking the player out |
| 2 | Segment per round vs per question | Per **round** |
| 3 | Host identity | Anonymous device token in the MVP, with export and import as backup; accounts later |
| 4 | Socket.IO vs raw `ws` | **Socket.IO**; raw `ws` is more work but shows more low-level socket handling |
| 5 | Round-robin wrong answer | Penalty, then the question **passes** on (`onWrong: "pass"`); `"close"` ends the question instead |
| 6 | Can a total go below zero | **Yes**, always. No floor and no setting |
| 7 | Hint vote denominator | Online players who can still answer, with the `min(eligible, …)` guard |
| 8 | Project name and package scope | `quizroom` / `@quizroom/*` |

### Risks

| Risk | Mitigation |
|---|---|
| Clock handling and deadline races | Server-owned clock, serial per-room queue, grace window, scenario tests on a fake clock |
| Host disconnects mid-game | Auto-pause after a grace period; reclaim with the host token |
| Reconnection edge cases | Identity bound to token, snapshot on rejoin, duplicate-tab replacement, bot simulation tests |
| Free-text grading disputes | Normalized match list, host judge mode, host override |
| Schema drift as features grow | `schemaVersion`, migrations, fixtures in CI |
| Scoring edge cases multiplying | Ledger model; scoring config as data; scenario tests per rule |
| Leaking answers to viewers | Server-side projection, leak tests on every scenario |
| Scope creep from the brownie list | Phases are ordered; the MVP is done at Phase 4 |
