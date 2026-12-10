# Realtime protocol

The schema package defines the client and server message envelopes. Messages are JSON objects with a `type`, optional UUID `requestId`, and a `data` object. Socket.IO transports them, but these shapes are independent of the transport.

## Client to server

| Type                   | Data                                                      | Purpose                                                            |
| ---------------------- | --------------------------------------------------------- | ------------------------------------------------------------------ |
| `room.join`            | `roomCode`, `displayName`, `role`, optional `resumeToken` | Join as player, spectator, or display                              |
| `room.resume`          | `resumeToken`                                             | Rebind a reconnecting player identity                              |
| `player.answer`        | `answer`                                                  | Submit text, numeric, boolean, or option ID(s)                     |
| `player.buzz`          | `{}`                                                      | Enter the current buzzer queue                                     |
| `player.hintVote`      | `hintIndex`                                               | Vote to reveal one hint                                            |
| `player.turnPass`      | optional `targetPlayerId`                                 | Pass a round-robin turn, optionally to a chosen eligible player    |
| `player.turnCancel`    | `{}`                                                      | Cancel the current round-robin question when allowed               |
| `host.createRoom`      | `quiz`, optional `roomCode`                               | Validate and create a room                                         |
| `host.command`         | `command`, optional `expectedRevision`                    | Start, advance, pause, resume, end, or cancel the current question |
| `host.kickPlayer`      | `playerId`, optional `reason`                             | Remove a player                                                    |
| `host.judgeAnswer`     | `playerId`, `correct`, optional `expectedRevision`        | Resolve a host-judged text answer                                  |
| `host.hintReveal`      | optional `hintIndex`                                      | Force reveal the next hint or a specific hint                      |
| `host.scoreAdjust`     | `playerId`, `points`, `reason`                            | Add a manual score adjustment                                      |
| `host.resolveTiebreak` | optional `winnerPlayerId`                                 | Resolve a tied finish; omit the winner to leave it unresolved      |

The server must derive role and player identity from the authenticated connection or resume token. A client supplied `playerId` is never authoritative. `expectedRevision` enables conflict detection for host actions.

## Server to client

| Type             | Data                                                      | Audience                     |
| ---------------- | --------------------------------------------------------- | ---------------------------- |
| `room.joined`    | `role`, optional `playerId` and `resumeToken`, `revision` | Joining connection           |
| `view.public`    | `revision`, `view`                                        | Players, spectators, display |
| `view.private`   | `revision`, `view`                                        | One player                   |
| `view.host`      | `revision`, `view`                                        | Host                         |
| `view.reveal`    | `revision`, `view`                                        | According to reveal policy   |
| `room.closed`    | `reason`                                                  | Room members                 |
| `protocol.error` | `code`, `message`, optional `details`                     | Requesting connection        |
| `pong`           | `serverTime`                                              | Requesting connection        |

Public views contain only shared information. Correct answers, unrevealed hints, and per-player answer content must not be placed in a public view. Private views carry the recipient's answer state, option ordering and eligibility. Host views include all attempts, the ledger, and tie-break eligibility/stalemate state. Reveal views are emitted only after the answer is closed or a host action permits disclosure. Each view includes a session `revision`; consumers should ignore older revisions. A server adapter supplies the authenticated player identity for player actions; any player IDs in host actions are authorized against the host connection.

Errors use stable codes: `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `ROOM_FULL`, `ROOM_CLOSED`, `ALREADY_SUBMITTED`, `INVALID_ANSWER`, `NOT_ACCEPTING_ANSWERS`, `INVALID_PHASE`, `RATE_LIMITED`, `CONFLICT`, and `INTERNAL`. Human-readable messages may change; clients should branch on `code`.

Socket.IO acknowledgements may wrap a correlated response, but they must carry the same `requestId` semantics. Reconnect is identity based: tokens bind a player, while sockets are disposable.
