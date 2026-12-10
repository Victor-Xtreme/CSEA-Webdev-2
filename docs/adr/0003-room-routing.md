# ADR-0003: One room lives on one server instance

Status: accepted (implemented in Phase 8; nothing to build before then)

## Context

Scaling horizontally must not mean distributing one room's state across instances, which would need locks around every answer.

## Decision

A room lives on exactly one instance. The client knows the room code before it connects, so the proxy routes by consistent hash of the room code (`hash $arg_room consistent` in nginx). Redis holds the room-code registry (uniqueness across instances) and periodic room snapshots so a restarted instance can restore its rooms. The Socket.IO Redis adapter is a fallback for cross-instance emits.

## Consequences

- No distributed locking; the single-instance engine model holds.
- A room is as available as its instance. Snapshots bound the loss on a crash; they do not make it zero.
- A room cannot be moved between instances while running.
- Until Phase 8, everything runs on one instance with an in-memory store behind the same interface.
