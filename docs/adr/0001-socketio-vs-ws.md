# ADR-0001: Socket.IO rather than raw `ws`

Status: accepted

## Context

The game needs rooms, per-connection acknowledgements, heartbeats and automatic reconnection. Players are on phones and flaky networks, so reconnection is routine, not exceptional.

## Decision

Use Socket.IO on the server and `socket.io-client` in the browser. The message envelopes in `packages/schema/src/protocol` are plain JSON and do not depend on Socket.IO, so the transport can be replaced.

## Consequences

- Rooms, acknowledgements, heartbeat and reconnect come built in; we do not rewrite them.
- Identity is a token, never a socket (see the protocol doc), so Socket.IO's reconnect fits: a new socket rebinds to the same player.
- We accept the protocol overhead and some lock-in. At this scale (hundreds of players per room) the overhead is irrelevant.
- Raw `ws` would show more low-level socket handling but means hand-rolling heartbeat, reconnect and room broadcast, which is not where the interesting work is.
