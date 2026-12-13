# Quizroom

A real-time multiplayer quiz. A host runs a quiz in a room; players, spectators and a projector display connect over WebSockets. The server owns the clock, the grading and the scores.

Question types: multiple choice, true/false, written answer, numeric. Round types: everyone answers, buzzer, round-robin with passing. Scoring supports negative marks, speed bonuses and pass penalties. Quizzes are plain JSON files you can export and import.

## Status

| Part | State |
|---|---|
| `packages/schema`: quiz format, views, protocol | done |
| `packages/engine`: grading, scoring, game logic, projections | done |
| `apps/server`: rooms, sockets, REST API, Postgres metadata | Phases 3–5 done; Phase 6 persistence/history in progress |
| `apps/web`: host, player, spectator and display screens | Phases 4–5 done; Phase 6 host history in progress |

The plan and the reasoning behind it are in [`docs/ROADMAP.md`](docs/ROADMAP.md).

<details>
<summary>Prototype host IDs and security scope</summary>

Hosts choose a plain string ID. The server uses that value to associate quizzes, rooms, and history, but it does not verify that a request really belongs to that host. Anyone who knows an ID can use it to access or change the associated data and control its active rooms. Host authentication and authorization were beyond the scope of this project, so do not treat host IDs as passwords or private credentials.

Existing quizzes remain under their previous host UUID string after the database migration. Enter that exact ID to keep using them; you can find prior IDs in the `hosts.id` column. New hosts can choose a readable ID.

</details>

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

Players join using a host ID and room name. Room names are scoped to a host, so different hosts can use the same name. Ended room processes stay available for five minutes so players can view final results. A background cleanup removes them from memory after that; if more than 100 ended rooms accumulate, it removes the oldest completed rooms first. Persisted session records remain available in recent history.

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
