# Quizroom

A real-time multiplayer quiz. A host runs a quiz in a room; players, spectators and a projector display connect over WebSockets. The server owns the clock, the grading and the scores.

Question types: multiple choice, true/false, written answer, numeric. Round types: everyone answers, buzzer, round-robin with passing. Scoring supports negative marks, speed bonuses and pass penalties. Quizzes are plain JSON files you can export and import.

## Status

| Part | State |
|---|---|
| `packages/schema`: quiz format, views, protocol | done |
| `packages/engine`: grading, scoring, game logic, projections | done |
| `apps/server`: rooms, sockets, REST API, persistence and recovery | Phases 3–8 complete for the demo; large-scale validation deferred |
| `apps/web`: host, player, spectator and display screens | Phases 4–9 complete |

The plan and the reasoning behind it are in [`docs/ROADMAP.md`](docs/ROADMAP.md).

<details>
<summary>Prototype host IDs and security scope</summary>

Hosts choose a plain string ID. The server uses that value to associate quizzes, rooms, and history, but it does not verify that a request really belongs to that host. Anyone who knows an ID can use it to access or change the associated data and control its active rooms. Host authentication and authorization were beyond the scope of this project, so do not treat host IDs as passwords or private credentials.

Existing quizzes remain under their previous host UUID string after the database migration. Enter that exact ID to keep using them; you can find prior IDs in the `hosts.id` column. New hosts can choose a readable ID.

</details>

## Requirements

- Node (current LTS) and pnpm (the version is pinned in `package.json`)
- Docker with the Compose plugin, for Postgres and Redis

## Local development

```sh
pnpm install
docker compose -f docker-compose.dev.yml up -d   # Postgres and Redis
cp .env.example .env
pnpm typecheck && pnpm lint && pnpm test
```

## Scaled deployment preview

The Phase 8 Compose stack runs Postgres, Redis, two server replicas, the web app, and an Nginx proxy. Run `docker compose up --build` and open `http://localhost:8080`. Rooms are consistently routed by a host ID and room name key; Redis stores snapshots, active room-name claims, and player resume tokens.

Run the room load test against that stack with `pnpm loadtest`. Set `LOADTEST_PLAYERS` (up to 1000) and `LOADTEST_URL` to adjust the run. The default is 300 players at `http://localhost:8080`; it reports join time and question-view latency.

## Separate frontend and server deployment

Live demo: [Quizroom](https://quizroomweb-production.up.railway.app/)

The frontend and API run as separate Railway services from this monorepo. Set each service's root directory to `/`, then select its Dockerfile:

- Web service: `apps/web/Dockerfile` (Nginx listens on port `8080`).
- Server service: `apps/server/Dockerfile` (the app listens on Railway's `PORT`, defaulting to `3000`).

Set these environment variables:

- On the server: `WEB_ORIGINS` is a comma-separated allowlist of the frontend's exact origins, including `https://` and any custom domain. For example: `https://quizroomweb-production.up.railway.app`.
- On the frontend: `VITE_SERVER_URL` is the server's public base URL, for example `https://quizroomserver-production.up.railway.app` (no trailing slash). This is read during the Docker build, so redeploy the web service after changing it.
- `DATABASE_URL` and `REDIS_URL` are optional. If omitted, the server uses in-memory storage for quizzes, sessions, rooms and reconnect tokens. This is suitable for a disposable demo; all of that data is lost when the server restarts or spins down. Add Postgres and Redis-compatible services and set both URLs when persistence and multi-instance room sharing are needed.

The web Docker image includes the React Router fallback. Keep a single server instance for the in-memory demo; enabling multiple instances requires Redis and the shared room routing setup.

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
