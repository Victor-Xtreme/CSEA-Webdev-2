# ADR-0003: One room lives on one server instance

Status: accepted (implemented in Phase 8; nothing to build before then)

## Context

Scaling horizontally must not mean distributing one room's state across instances, which would need locks around every answer.

## Decision

A room lives on exactly one instance. Clients identify it by the host ID and room name before connecting. A future proxy/router should route that pair consistently; the server's private UUID room key must not be required from clients. Redis holds the host/name registry (uniqueness across instances while active) and periodic room snapshots so a restarted instance can restore its rooms. The Socket.IO Redis adapter is a fallback for cross-instance emits.

## Consequences

- No distributed locking; the single-instance engine model holds.
- A room is as available as its instance. Snapshots bound the loss on a crash; they do not make it zero.
- A room cannot be moved between instances while running.
- Until Phase 8, everything runs on one instance with an in-memory store behind the same interface.
