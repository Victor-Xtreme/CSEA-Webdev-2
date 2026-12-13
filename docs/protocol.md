# Realtime protocol

The schema package defines the client and server message envelopes in `packages/schema/src/protocol`. Messages are JSON objects with a `type`, optional UUID `requestId`, and a `data` object. Socket.IO transports them, but the shapes are independent of the transport.

The server sends **views, not events**. After a state change it sends each audience a fresh projection tagged with the session `revision` (ADR-0005). Clients keep the highest revision and ignore older ones. A reconnecting client receives the current views; no event replay is needed.

## Client to server

Every player message about the active question carries its `questionId`. A stale question ID is rejected with `STALE_QUESTION`, so a late message cannot apply to a later question.

| Type | Data | Purpose |
|---|---|---|
| `room.join` | `hostId`, `roomName`, `displayName`, `role`, optional `resumeToken` | Join as player, spectator, or display |
| `room.resume` | `resumeToken` | Rebind a reconnecting player identity |
| `player.answer` | `questionId`, `answer` | Submit text, numeric, boolean, or option ID(s) |
| `player.buzz` | `questionId` | Enter the buzzer queue |
| `player.hintVote` | `questionId`, `hintIndex` | Vote to reveal the next hint |
| `player.pass` | `questionId`, optional `targetPlayerId` | Pass a round-robin turn to a chosen or random player |
| `player.cancelTurn` | `questionId` | Cancel the question when the round allows it |
| `host.createRoom` | Legacy message; rejected | Create rooms through `POST /api/rooms`, using the `x-host-id` header and a `roomName` |
| `host.command` | `command`, optional `questionId`, `expectedRevision` | Start, advance, pause, resume, end, or cancel the current question |
| `host.kickPlayer` | `playerId`, optional `reason` | Remove a player |
| `host.judgeAnswer` | `playerId`, `correct`, optional `questionId`, `expectedRevision` | Resolve or correct an answer verdict |
| `host.adjustScore` | `playerId`, `points`, `reason`, optional `expectedRevision` | Append a manual score adjustment |
| `host.revealHint` | optional `questionId`, `hintIndex`, `expectedRevision` | Reveal a hint without waiting for a vote |
| `host.resolveTiebreak` | optional `winnerPlayerId`, `expectedRevision` | Resolve a tie-break nobody won |

The server derives role and player identity from the connection or resume token. A client-supplied `playerId` is never authoritative for player actions. Host identity is currently a plain `hostId` string with no ownership check; anyone who knows it can act as that host. This is a project-scope limitation, not an authentication design. Host `questionId` is optional; when supplied and stale, the command is dropped and logged. `expectedRevision` enables conflict detection.

## Server to client

| Type | Data | Audience |
|---|---|---|
| `room.joined` | `role`, optional `playerId` and `resumeToken`, `revision` | Joining connection |
| `view.public` | `revision`, `view` | Players, spectators, display |
| `view.private` | `revision`, `view` | Each connected player receives their own |
| `view.host` | `revision`, `view` | Host |
| `view.reveal` | `revision`, `view` | Everyone when the round's reveal policy releases answers; may be sent for earlier questions together |
| `room.closed` | `reason` | Room members |
| `protocol.error` | `code`, `message`, optional `details` | Requesting connection |
| `pong` | `serverTime` | Requesting connection |

The engine returns effects; the server turns them into projections of the updated state:

| Effect | Server sends |
|---|---|
| `public` / `view.public` | `projectPublic(session)` to the public channel |
| `host` / `view.host` | `projectHost(session)` to the host |
| `players` / `view.private` | `projectPrivate(session, playerId)` to each connected player |
| `all` / `view.reveal` | The released question's reveal projection to everyone |

Public views contain only shared information. Correct answers are withheld until each round's `revealAnswers` policy releases them (`immediate`, `endOfRound`, `endOfQuiz`, or `never`); released answers are retained in the public snapshot so reconnecting clients can review them. Unrevealed hints and per-player answer content never appear in public views. A public question also carries its segment and tie-break flag, current scoring stakes, turn or buzzer state, hint progress, and `openedAt`. For image questions, `openedAt` is later than display time by `IMAGE_PREPARE_MS`; clients should wait until then before enabling input. Private `canAnswer`, `canBuzz`, `canPass`, and `canCancelQuestion` flags do not account for this delay, so `openedAt` remains authoritative during image preparation.

Private views carry the recipient's answer state, option ordering, and eligibility. Correctness is withheld until the round's reveal policy releases it. Option order is seeded from the session, question, and player so reconnecting players see the same order. Host views include player answer history and the score ledger. Kicked players are excluded from the public player list and leaderboard; their ledger history remains visible to the host.

Errors use stable codes: `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `ROOM_FULL`, `ROOM_CLOSED`, `ALREADY_SUBMITTED`, `INVALID_ANSWER`, `STALE_QUESTION`, `NOT_ACCEPTING_ANSWERS`, `INVALID_PHASE`, `RATE_LIMITED`, `CONFLICT`, and `INTERNAL`. Human-readable messages may change; clients should branch on `code`.

Socket.IO acknowledgements may wrap a correlated response, but they must carry the same `requestId` semantics. Reconnect is identity based: tokens bind a player, while sockets are disposable.
