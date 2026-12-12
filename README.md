# Quizroom

A real-time multiplayer quiz. A host runs a quiz in a room; players, spectators and a projector display connect over WebSockets. The server owns the clock, the grading and the scores.

Question types: multiple choice, true/false, written answer, numeric. Round types: everyone answers, buzzer, round-robin with passing. Scoring supports negative marks, speed bonuses and pass penalties. Quizzes are plain JSON files you can export and import.

## Status

| Part | State |
|---|---|
| `packages/schema`: quiz format, views, protocol | done |
| `packages/engine`: grading, scoring, game logic, projections | done |
| `apps/server`: rooms, sockets, REST API, Postgres metadata | Phases 3–5 done; durable answer history pending (Phase 6) |
| `apps/web`: host, player, spectator and display screens | Phases 4–5 done; history and polish pending |

The plan and the reasoning behind it are in [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Requirements

- Node (current LTS) and pnpm (the version is pinned in `package.json`)
- Docker with the Compose plugin, for Postgres and Redis

## Getting started

```sh
pnpm install
docker compose -f docker-compose.dev.yml up -d   # Postgres and Redis
cp .env.example .env
pnpm typecheck && pnpm lint && pnpm test
```

Run everything from the repository root; use `pnpm --filter @quizroom/<package> <script>` to target one package.

> **Development only:** `/admin` and `/api/admin/overview` are unauthenticated and expose operational details. Remove the admin route, API endpoint, and navigation link before deploying this app publicly.

Ended room processes stay available for five minutes so players can view final results. A background cleanup removes them from memory after that; if more than 100 ended rooms accumulate, it removes the oldest completed rooms first. Persisted session records remain available in recent history.

## Layout

```
packages/schema   the contracts: quiz file format, runtime types, views, protocol (depends on zod only)
packages/engine   pure game logic: (session, command, now, random) -> { session, effects }
apps/server       sockets, rooms, timers, persistence
apps/web          the browser apps (never imports the engine)
docs/             roadmap, quiz format, protocol, decision records (docs/adr)
```

## Documentation

- [Quiz file format](docs/quiz-format.md)
- [Realtime protocol](docs/protocol.md)
- [Architecture decisions](docs/adr)
