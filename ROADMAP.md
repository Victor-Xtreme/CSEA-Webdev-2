# Quizroom — Project Roadmap

> Working name: **quizroom** (rename freely). Status: draft v1, 2026-12-04.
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
├── tsconfig.base.json
├── eslint.config.js                  # includes import-boundary rules (see section 5)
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
