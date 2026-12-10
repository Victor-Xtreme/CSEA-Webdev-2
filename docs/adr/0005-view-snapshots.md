# ADR-0005: Send views, not events

Status: accepted

## Context

The first design had many small server events (`question.open`, `buzzer.claimed`, `turn.changed`, ...) that clients applied to local state. That makes reconnection and spectators hard (they need a replay) and lets clients drift.

## Decision

After every state change the server sends fresh projections of the new state, numbered by the session `revision`: `view.public`, `view.private`, `view.host`, `view.reveal`. The engine has no other kind of broadcast. Clients replace their state with the latest view and ignore older revisions.

Projection is server-side, in one place (`packages/engine/src/project.ts`), so every visibility rule lives there and is covered by tests that check each projection against its schema and that public views never contain answer fields.

## Consequences

- Reconnect, spectators and the projector display need no replay: they just receive the current views.
- A client cannot drift from the server; it holds no game rules.
- Messages are larger than deltas. Public views are small and broadcast once; only `view.private` is per player.
- Animations and cues ("buzzed!", "your turn") are derived on the client by comparing consecutive views.
