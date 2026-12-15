# Quizroom — Project Roadmap

> Working name: **quizroom** (rename freely). Status: Phases 0 to 9 complete for the demo scope. Large-scale multi-replica and load validation are deferred. Updated 2026-12-15 for deployment and final polish.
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

- Create and join rooms by host ID plus room name; names are scoped to a host so separate hosts can reuse them.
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
| Round robin | Asked player answers or passes; the host chooses a random or selected eligible player, or cancels the turn. |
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
| Redis and horizontal scaling | 8 |
| Dockerfile and docker-compose | Dev compose in 0, full in 8 |

### 1.4 Non-goals

Host authentication and ownership checks (outside this project's scope), native mobile apps, voice answers, teams, wagers, payments.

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
│       ├── 0004-host-identity.md
│       └── 0005-view-snapshots.md
├── packages/
│   ├── schema/                       # @quizroom/schema — contracts, no logic beyond data
│   │   ├── package.json
│   │   ├── fixtures/                 # valid and invalid sample quizzes
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── ids.ts                # PlayerId, QuestionId, room identifiers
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
│           ├── players.ts            # who still takes part (kicked players are excluded)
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
│   │       │   └── plugins/          # hostIdentity.ts (plain IDs; no auth)
│   │       ├── realtime/
│   │       │   ├── gateway.ts        # Socket.IO server setup
│   │       │   ├── handlers/         # join.ts, answer.ts, host.ts, hints.ts
│   │       │   ├── channels.ts       # public / host / per-player channels
│   │       │   ├── rateLimit.ts
│   │       │   └── timeSync.ts
│   │       ├── rooms/
│   │       │   ├── RoomManager.ts    # lifecycle, lookup, cleanup
│   │       │   ├── Room.ts           # command queue + engine + effect runner
│   │       │   └── scheduler.ts      # timers → timer.fired commands
│   │       ├── effects/
│   │       │   └── runEffects.ts     # broadcast views, schedule, persist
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
  revealAnswers?: "immediate" | "endOfRound" | "endOfQuiz" | "never"; // default immediate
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

1. Built-in constants: `timeLimitSec 20`, `shuffleOptions false`, `correct 10`, `incorrect 0`, `noAnswer 0`, `speed none`, `hintVoting { ratio 1/3, minVotes 2 }`
2. `quiz.defaults`
3. `round.defaults`
4. `question.settings`

Merge rules:

- Plain objects merge field by field.
- Arrays replace wholesale (for example `multipliers`).
- Tagged unions replace wholesale (`speed` cannot be half-overridden).
- Export preserves inheritance as authored; an optional `flatten` option produces fully resolved output.

### 6.3 Runtime model (one live session)

These are the types in `packages/schema/src/session/types.ts`. They are internal to the server (there is no wire schema for a whole session yet; Phase 8 adds one so Redis snapshots can be validated on restore).

```ts
export interface Session {
  id: SessionId;
  hostId: string;
  roomName: string;
  /** Private server routing key. Players join with hostId + roomName. */
  roomCode: string;
  phase: "lobby" | "running" | "paused" | "ended";
  quiz: ResolvedQuiz;                 // frozen snapshot at start
  players: Record<PlayerId, PlayerState>;
  currentRoundIndex: number;
  currentQuestionIndex: number;
  questionRun: QuestionRun | null;    // the question currently in play
  ledger: LedgerEntry[];
  createdAt: number; startedAt: number | null; finishedAt: number | null;
  revision: number;                   // increments on every state change; tags every view
  tieBreakEligiblePlayerIds?: PlayerId[] | null;
  tieBreakStalemate?: boolean;
  winnerPlayerId?: PlayerId | null;
  pauseStartedAt?: number | null;
  kickedPlayerIds?: PlayerId[];
}

export interface PlayerState {
  id: PlayerId; displayName: string; connected: boolean; joinedAt: number; lastSeenAt: number;
}

export interface QuestionRun {
  roundId: RoundId;
  questionId: QuestionId;
  phase: "preparing" | "open" | "closed" | "revealed" | "cancelled";
  segmentPhase: "answering" | "buzzing" | "buzzClaiming" | "buzzAnswering" | "turn" | "judging" | null;
  openedAt: number;                   // when answers are accepted from; later than "now" for an image question
  deadlineAt: number | null;
  hardDeadlineAt?: number | null;     // buzzer: end of the whole question
  attempts: Record<PlayerId, Attempt>;  // at most one attempt per player per question
  eligiblePlayerIds: PlayerId[];      // fixed when the question opens
  buzzQueue: PlayerId[];
  currentPlayerId: PlayerId | null;   // turn holder (round-robin) or the buzzer who has the floor
  passCount: number;                  // round-robin pass depth
  servedPlayerIds?: PlayerId[];       // round-robin: who has already had the question
  lockedOutPlayerIds?: PlayerId[];    // buzzer lockout
  hintVotes: Record<string, PlayerId[]>;
  revealedHintIndexes: number[];
  correctRank?: number;               // arrival order among correct answers (rank scoring)
  isTiebreak?: boolean;
  winnerPlayerId?: PlayerId | null;
  // plus the paused-time bookkeeping: remainingMs, hardRemainingMs, buzzClaim*
}

export interface Attempt {
  playerId: PlayerId; submittedAt: number; answer: string | string[] | boolean | number;
  result: "correct" | "incorrect" | "pending"; elapsedMs: number; points?: number;
}

export interface LedgerEntry {
  id: string; playerId: PlayerId; questionId: QuestionId | null; attemptId?: string;
  kind: "award" | "void" | "adjustment"; points: number; voidsEntryId?: string; reason?: string;
  createdAt: number; createdBy: "engine" | "host"; voided: boolean;
}
```

Rules that hold across the model:

- A player's total is the plain sum of their non-voided ledger entries. There is no floor: totals can go negative.
- Kicked players are not shown in the public player list or the leaderboard, are never eligible for a question, and cannot take part in or cause a tie-break. Their ledger history stays.
- `elapsedMs` is measured from `openedAt` (shifted forward by any paused time), except in round-robin where it is measured from the start of the current turn.

### 6.4 Database (Postgres)

The quiz file is stored as validated JSONB instead of being normalized into question tables. The file format is the model.

| Table | Key columns | Notes |
|---|---|---|
| `hosts` | `id text`, `created_at` | User-chosen host ID; currently not authenticated |
| `quizzes` | `id`, `host_id`, `title`, `schema_version`, `definition jsonb`, `created_at`, `updated_at` | Definition validated by Zod on every write |
| `sessions` | `id`, `quiz_id`, `host_id`, private `room_code`, `room_name`, `quiz_snapshot jsonb`, `status`, `started_at`, `ended_at` | Snapshot is frozen; room names can repeat across hosts and sessions |
| `session_players` | `id`, `session_id`, `name`, `joined_at`, `final_score`, `final_rank` | One row per player per session |
| `attempts` | `id`, `session_id`, `player_id`, `question_id`, `answer jsonb`, `elapsed_ms`, `pass_depth`, `verdict`, `received_at` | Written at question close, not on the hot path |
| `ledger_entries` | `id`, `session_id`, `player_id`, `question_id`, `attempt_id`, `kind`, `points`, `reason`, `created_by`, `voided`, `at` | Source of truth for scores and analytics |

Live game state stays in memory (and Redis snapshots in phase 8). Session history, attempts, and ledger entries are currently upserted at game state persistence points.

### 6.5 Views (what each viewer may see)

The server sends **views, not events** (ADR-0005). After every state change each audience gets a fresh projection of the new state, tagged with the session `revision`. Clients keep the latest revision, ignore older ones, and derive any animation by comparing consecutive views. There is no replay: a reconnecting client just receives the current views.

**Viewer roles:** `host`, `player`, `spectator`, `display`. `spectator` and `display` share the public projection; `display` only differs in layout (and the join code and QR in the lobby).

| Field | Host | Player | Spectator / Display |
|---|---|---|---|
| Prompt, image, options | yes | yes | yes |
| Segment, tie-break flag | yes | yes | yes |
| Points at stake (`stakes.ifCorrect` / `ifIncorrect`) | yes | yes | yes |
| Whose turn it is (round-robin), who has the floor and who is locked out (buzzer) | yes | yes | yes |
| Hint progress (authored, votes, needed) | yes | yes | yes |
| Correct answer | yes | at reveal | at reveal |
| Accepted answers, tolerance, match rules, judge mode | yes | never | never |
| Revealed hints | yes | yes | yes |
| Unrevealed hint text | yes | never | never |
| Who has answered (counts) | yes | yes | yes |
| What others answered | live | at reveal | at reveal |
| Own submission, result and points | n/a | yes | n/a |
| Leaderboard (kicked players excluded) | yes | yes | yes |

Rules that exist to prevent leaks:

- Tolerance never leaves the server (it narrows the answer).
- No public key is named `correct`: the leak test treats that as a leak. Points at stake are `ifCorrect` / `ifIncorrect`.
- Public views are checked on every test scenario for answer fields and unrevealed hints.

**Public view** (to players, spectators, display; broadcast once), abridged:

```json
{
  "type": "view.public",
  "data": {
    "revision": 12,
    "view": {
      "sessionId": "s1", "roomName": "final-round", "revision": 12, "phase": "running",
      "round": { "id": "r2", "title": "Pass it on", "index": 2, "total": 3 },
      "question": {
        "phase": "open", "segmentPhase": "turn", "index": 1, "total": 1,
        "segment": "roundRobin", "tiebreak": false,
        "stakes": { "ifCorrect": 7, "ifIncorrect": -3 },
        "turn": { "playerId": "p2", "passCount": 1, "maxPasses": 2 },
        "buzz": null,
        "hintProgress": { "total": 0, "votes": 0, "needed": 0 },
        "content": { "questionId": "q2", "type": "numeric", "prompt": { "text": "Speed of light in km/s?" }, "hints": [] },
        "openedAt": 1764850003000, "deadlineAt": 1764850023000
      },
      "players": [ { "id": "p1", "displayName": "One", "connected": true } ],
      "answeredCount": 0, "eligibleCount": 2,
      "leaderboard": [ { "playerId": "p1", "displayName": "One", "points": 10, "rank": 1 } ]
    }
  }
}
```

`openedAt` may be later than the moment the question was shown: a question with an image opens `IMAGE_PREPARE_MS` after it is shown so the image can load first. Until `openedAt` the server refuses answers, buzzes and passes, and clients should disable input on their synchronised clock.

**Private view** (one player; sent to every connected player on every revision):

```json
{
  "type": "view.private",
  "data": { "revision": 12, "view": {
    "playerId": "p2", "submitted": false, "result": null, "points": null,
    "canAnswer": true, "canBuzz": false, "canPass": true, "canCancelQuestion": false, "canVoteHint": false,
    "revealedHintIndexes": [], "hintVoteCounts": {},
    "optionOrder": ["b", "a", "c"], "isCurrentTurn": true
  } }
}
```

**Option shuffling.** The public view carries the options once, in authored order. When shuffling is on, `optionOrder` in the private view gives that player's order, seeded from the session, question and player, so a reconnecting player always sees the same order. Pinned options keep their positions. The display screen always shows the authored order.

**Host view.** All attempts, the ledger, hint votes and every control the host can use, plus the public view.

### 6.6 Protocol

Message naming is `domain.action`. Envelopes are `{ type, requestId?, data }`. Schemas: `packages/schema/src/protocol`. The full tables are in `docs/protocol.md`; the summary:

**Client to server.** Every player message about the question in play names it (`questionId`); a mismatch is refused with `STALE_QUESTION` and changes nothing.

| Message | Who |
|---|---|
| `room.join` (`hostId` + `roomName`), `room.resume` | any |
| `player.answer`, `player.buzz`, `player.hintVote` | player |
| `player.pass` (optional `targetPlayerId`), `player.cancelTurn` | player holding a round-robin turn |
| `host.createRoom`, `host.command` (start, advance, pause, resume, end, cancelQuestion), `host.kickPlayer` | host |
| `host.judgeAnswer`, `host.adjustScore`, `host.revealHint`, `host.resolveTiebreak` | host |

Host messages may carry `expectedRevision` (conflict detection) and, where it matters, `questionId`; a host command for a question that has moved on is dropped and logged.

**Server to client:** `room.joined`, `view.public`, `view.private`, `view.host`, `view.reveal`, `room.closed`, `protocol.error`, `pong`.

**Channels (Socket.IO rooms):** `room:{code}:public` (players, spectators, display), `room:{code}:host`, and `player:{id}` for private views.

**How the engine's effects become messages.** The engine can emit exactly four broadcasts, and the server turns each into projections of the new state:

| Effect | Server sends |
|---|---|
| `public` / `view.public` | `projectPublic` to the public channel |
| `host` / `view.host` | `projectHost` to the host |
| `players` / `view.private` | `projectPrivate` to each connected player, one message each |
| `all` / `view.reveal` | `projectReveal` to everyone |

**Error codes:** `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `ROOM_FULL`, `ROOM_CLOSED`, `ALREADY_SUBMITTED`, `INVALID_ANSWER`, `STALE_QUESTION`, `NOT_ACCEPTING_ANSWERS`, `INVALID_PHASE`, `RATE_LIMITED`, `CONFLICT`, `INTERNAL`.

**Reconnect.** A client reconnects with its token. The server rebinds the new socket to the same player and sends the current views. No event replay is needed.

### 6.7 HTTP API

| Method and path | Purpose |
|---|---|
| `POST /api/hosts` | Register a user-chosen host ID |
| `GET /api/quizzes` · `POST /api/quizzes` | List and create quizzes (body validated against the schema) |
| `GET /api/quizzes/:id` · `PUT` · `DELETE` | Read, update, delete |
| `POST /api/quizzes/import` | Validate and import a quiz file |
| `GET /api/quizzes/:id/export?flatten=` | Export the quiz file |
| `POST /api/rooms` | Create a host-scoped room from a quiz; returns room name and session ID |
| `GET /api/hosts/:hostId/rooms/:roomName` | Pre-join check for a host-scoped room |
| `GET /api/rooms` | Public room listing (phase 7) |
| `GET /api/sessions` · `GET /api/sessions/:id` | History and results (phase 6) |
| `GET /healthz` | Liveness and readiness |

---

## 7. Game engine design

### 7.1 Command and effect model

```ts
reduce(session: Session, command: Command, now: number, random: () => number): { session: Session; effects: Effect[] }
```

- **Commands** come from players, the host, or timers: `player.join`, `answer.submit`, `buzz`, `turn.pass`, `hint.vote`, `game.start`, `question.next`, `question.cancel`, `judge.decide`, `timer.fired`, and so on. Player commands about the question in play carry its `questionId`; the engine refuses a mismatch (`STALE_QUESTION`). Host commands may carry one; a stale host command is dropped and logged.
- **Effects** are descriptions of side effects, and the set is closed: `broadcast` (only the four view projections in 6.6), `scheduleTimer`, `cancelTimer`, `persist`, `log` and `protocolError`. The server executes them; the engine never does.
- Each `Room` on the server runs a **serial command queue**. Commands are applied one at a time, which removes answer-at-the-deadline races by construction.
- Timers live in the server's scheduler. The engine emits `scheduleTimer({ id, at, purpose })`; when it fires, the server feeds back `timer.fired`. Purposes: `question`, `turn`, `buzzClaim`, `buzzAnswer`.

### 7.2 Phases

**Session:** `lobby → running ⇄ paused → ended`.

**Question run:** `open → closed → revealed`, with `cancelled` reachable from `open` or `closed`. (`preparing` exists in the type but a question moves straight to `open`.)

- **Preparing window.** A question with an image opens `IMAGE_PREPARE_MS` (3 seconds) after it is shown, so the image can load before the clock starts. It is expressed as `openedAt` being in the future, not as a separate phase and timer: the content is visible, answers, buzzes and passes are refused until `openedAt`, and every deadline is measured from it. Pausing shifts `openedAt` and the deadlines together.
- `open`: the segment machine decides who may answer.
- `closed`: answers are locked; host-judged answers may still be pending.
- `revealed`: question answers are released according to the round's `revealAnswers` policy; the host retains full answer and score history.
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
- **No-answer points** (`noAnswer`) are given only in everyone-answers rounds, to eligible players who did not answer. In a buzzer round only one player can answer at a time, so players who never buzzed are not penalised.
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
- **Host disconnect:** after a short grace period the session auto-pauses. The host reconnects using the same host ID and room name. A co-host role is out of scope.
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

### Phase 1 — Data contracts (`packages/schema`) — done

- Zod schemas and types for the quiz file, settings, scoring, questions and answers (section 6.1).
- `validate.ts` cross-field rules; `migrate.ts` with the version scaffold; `resolve.ts` inheritance (6.2); `io.ts` export and import including `flatten`.
- Runtime types (`session/types.ts`), view types (`views/*`), protocol messages and error codes (`protocol/*`).
- `fixtures/` with valid and deliberately invalid quizzes covering every question type and segment.
- `docs/quiz-format.md` generated or hand-maintained alongside.

**Exit:** every fixture validates or fails with the expected JSON path; `export → import → export` is byte-stable; `resolve` has table-driven tests for every merge rule; invalid files never throw uncaught errors.

### Phase 2 — Pure engine (`packages/engine`) — done

Built, with these differences from the plan below: views replace events (ADR-0005), question ids on player messages, image questions open late instead of through a `preparing` timer, and kicked players are excluded from leaderboards and ties. All segments, hints, judging, pause, cancel and tie-breaks have scenario tests; every projection is checked against its schema.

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

Complete: the serialized room actor, in-memory room manager/store, Fastify and Socket.IO gateway, host ID lookup, player join/rejoin, effect-to-view runner, rate limiter, timer scheduler, health endpoint, PostgreSQL schema/repository, quiz/session REST routes, and end-to-end game simulation are implemented. Host identity is a plain string and has no security checks in this project.

- **Effect runner** (`effects/runEffects.ts`): turns the engine's four broadcast effects into projections (section 6.6), runs timers through the scheduler, and persists. It is the only place that knows which socket gets which view.
- Config, logger, Fastify, Socket.IO gateway, channels (`public`, `host`, `player:{id}`).
- `Room` actor (serial queue + engine + effect runner), `RoomManager`, host/name lookup with private UUID keys, scheduler, in-memory store behind `RoomStore`.
- Handlers for join and rejoin by token, answer, buzz, pass, hint vote, and all host commands.
- Time sync, rate limiting, input size limits.
- Postgres via Drizzle for hosts, quizzes, and session metadata; REST endpoints for quiz CRUD, import and export, host auth, room creation/lookup, and session history.
- `scripts/simulate-game.ts`: `pnpm simulate:game` runs 50 Socket.IO bots through a full game, disconnects and resumes one mid-question, and checks concurrent-room isolation and final scores.

**Exit verified:** 50 bots play a full `everyone` game against one server with expected scores; disconnecting and reconnecting mid-question preserves play; two concurrent rooms stay isolated. The simulation is also covered by the server test suite.

### Phase 4 — Web client MVP (`apps/web`) — done

- Net layer: socket, reconnect with token and `seq`, clock offset, Zustand store fed by server messages. The store applies snapshots and events only; it holds no game rules.
- **Player:** join by code, lobby, question screens per type, countdown, ack and waiting states, reveal, leaderboard.
- **Host:** quiz list, quiz editor (rounds, questions, settings), import and export, create room, control panel (start, next, reveal, end, live answered count).
- **Spectator:** read-only view.

**Exit verified:** the host dashboard and quiz editor, player and host room screens, spectator view, reconnect flow and server-synchronized question clock are implemented. Client reconnect is covered by a Socket.IO integration test.

### Phase 5 — Full segments and presentation — done

- Buzzer and round-robin UI, tie-break flow, pass menu (random, selected, cancel).
- Host judging queue for `judge: "host"` answers; host verdict override.
- Hint voting UI and host force-reveal.
- Option shuffling with pinned options.
- **Projector display** at `/display/:code`: large question, timer, join code and QR in the lobby, big leaderboard, no controls.
- Multi-select MCQ UI; image rendering with the description fallback; answered indicators.

**Exit verified:** `apps/server/src/test/phase5MixedGame.test.ts` runs a mixed quiz through host, display and two player clients. It covers host judging, voted and forced hints, shuffled multi-select options with a pinned option, selected round-robin pass, buzzer lockout and tie-break, final scoring, and public-only display state.

### Phase 6 — Persistence, history and analytics — done

- Session status, frozen quiz snapshots, player results, answer attempts, and score ledger entries persist transactionally on each state change. Ledger creator attribution is stored as well.
- `/history` shows per-question correctness, response times, option distribution, and per-player score, accuracy, and response summaries.
- `apps/server/src/test/persistence.test.ts` runs the same full-game persistence scenario against the memory repository and, when `TEST_DATABASE_URL` is set, PostgreSQL. It covers host-judged answers, a voided question and its ledger entries, final ranks and scores, and confirms later quiz edits do not alter the session snapshot.
- PostgreSQL integration check: set `TEST_DATABASE_URL` to a migrated development database and run `pnpm exec vitest run apps/server/src/test/persistence.test.ts`.
- Resume-after-crash is not promised here; it comes with Redis in Phase 8.

**Exit verified:** a finished game is reconstructable from PostgreSQL, including its scores, verdicts and voids, and editing the quiz afterwards does not change its stored history.

### Phase 7 — Host controls — done

- Host pause/resume, skip, kick, manual score adjustment, and question void controls are available through the host UI and realtime protocol.
- A running room auto-pauses after the last host connection disconnects for the configured grace period. Reconnecting a host with the same host ID and room name resumes a room paused by that mechanism; a manual pause remains paused.
- Room capacity is enforced through `MAX_PLAYERS`.
- Public/private room modes, password checks, and public room listings are out of scope for this project.

**Exit verified:** `apps/server/src/test/phase7HostControls.test.ts` exercises pause/resume, skip, manual score adjustment, kick, disconnect auto-pause, and host reclaim through connected clients. The existing host room and roster UI expose those controls. Access modes, passwords, and public listings have no implementation tasks in this roadmap.

### Phase 8 — Scale and operations — complete for demo scope

- **Implemented:** Redis room-name claims and versioned, validated room snapshots; restore same-owner rooms after a restart, mark old player sockets disconnected, and pause an interrupted running game with its remaining time preserved until the host reconnects; persist resume tokens in Redis.
- **Implemented:** stable host/name routing keys on room creation and Socket.IO connections, plus the Socket.IO Redis adapter for cross-instance broadcasts (ADR-0003).
- **Implemented:** full Compose topology with two server replicas, web, Postgres, Redis, and Nginx proxy; Redis and Postgres persistence volumes.
- **Implemented:** `scripts/loadtest.ts`, queue depth and answer latency metrics, and structured effect logs with host ID, room name, and revision sequence.
- **Deferred validation:** cross-replica room recovery and the several-hundred-player latency test remain useful before a larger public launch, but are outside the current single-instance demo scope.

**Exit:** single-instance demo deployment is the current target; Redis-backed recovery, routing and load-test tooling are implemented for a future scaled deployment.

### Phase 9 — Polish — done

- Quiz preparation now separates quiz defaults from round content, labels the round and question counts, and presents inherited settings in clearer override sections.
- The remaining room, player, projector, history and admin polish is accepted as sufficient for the current demo; additional transitions, sound cues and broader polish are optional follow-up work.

**Exit:** the quiz preparation UI received a final visual pass, and remaining polish was accepted as sufficient for the demo.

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

- The client knows the host ID and room name before connecting, so the proxy can route that pair consistently.
- Redis holds the active host/name registry, periodic room snapshots (restore after restart), and the Socket.IO adapter as a fallback for cross-instance emits.
- Postgres is never on the answer hot path.

**Observability:** pino logs including host ID, room name, player ID and `seq`; a metrics endpoint (active rooms, connected sockets, answer latency, queue depth per room).

---

## 11. Security and limits

- **Player resume tokens:** random, high-entropy, stored hashed, and never placed in URLs that get logged.
- **Host identity (prototype limitation):** `hostId` is a public plain string, not a credential. Anyone who knows one can access that host's quizzes and history or control its active rooms. Authentication and authorization are beyond the current project scope and must be added before treating this as a secure service.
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
| 3 | Host identity | User-chosen string ID for this project; no authentication or ownership checks |
| 4 | Socket.IO vs raw `ws` | **Socket.IO**; raw `ws` is more work but shows more low-level socket handling |
| 5 | Round-robin wrong answer | Penalty, then the question **passes** on (`onWrong: "pass"`); `"close"` ends the question instead |
| 6 | Can a total go below zero | **Yes**, always. No floor and no setting |
| 7 | Hint vote denominator | Online players who can still answer, with the `min(eligible, …)` guard |
| 8 | Project name and package scope | `quizroom` / `@quizroom/*` |
| 9 | Server messages | Views with a revision, not events (ADR-0005) |
| 10 | Stale messages | `questionId` on every player message about the question in play; `STALE_QUESTION` when it does not match |
| 11 | Buzzer `noAnswer` | Not applied to players who never buzzed |
| 12 | Kicked players | Left out of the leaderboard, the public player list and tie detection; ledger history kept; cannot rejoin the lobby |
| 13 | Image preparation | The question opens `IMAGE_PREPARE_MS` late (`openedAt` in the future) instead of a `preparing` phase with its own timer |
| 14 | Engine effects | A closed set; the only broadcasts are the four view projections |
| 15 | Room names | Host-scoped `(hostId, roomName)`; server routes by a private UUID |

### Risks

| Risk | Mitigation |
|---|---|
| Clock handling and deadline races | Server-owned clock, serial per-room queue, grace window, scenario tests on a fake clock |
| Host disconnects mid-game | Auto-pause after a grace period; reconnect with the host ID and room name |
| Reconnection edge cases | Identity bound to token, snapshot on rejoin, duplicate-tab replacement, bot simulation tests |
| Free-text grading disputes | Normalized match list, host judge mode, host override |
| Schema drift as features grow | `schemaVersion`, migrations, fixtures in CI |
| Scoring edge cases multiplying | Ledger model; scoring config as data; scenario tests per rule |
| Leaking answers to viewers | Server-side projection, leak tests on every scenario |
| Scope creep from the brownie list | Phases are ordered; the MVP is done at Phase 4 |
