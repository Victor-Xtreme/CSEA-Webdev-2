# ADR-0002: A pure game engine

Status: accepted

## Context

A quiz has many races: answers arriving at the deadline, a buzzer pressed by two players at once, a host cancelling mid-answer. It also depends on time and, for shuffling and random turns, on randomness.

## Decision

All game logic lives in `packages/engine` as one function:

`reduce(session, command, now, random) -> { session, effects }`

- No I/O, no `Date.now()`, no `Math.random()`. Time and randomness are arguments, so scenarios run on a fake clock.
- The input session is never mutated; the result is a new value.
- Side effects are described, not performed. The set is closed: `broadcast` (only the four view projections), `scheduleTimer`, `cancelTimer`, `persist`, `log` and `protocolError`.
- The server runs one serial command queue per room, so commands are applied one at a time and the engine needs no locking.

## Consequences

- Whole games are testable as scripted command sequences, including pause, cancel and host overrides.
- Grading and correct answers never reach a browser: `apps/web` may not import the engine (enforced by lint).
- Each command clones the session. That is cheap at this size and buys simple, safe code.
- The server owns anything that needs the outside world: timers, sockets, persistence.
