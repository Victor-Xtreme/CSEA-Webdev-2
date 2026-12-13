# ADR-0004: Host IDs for the project prototype

Status: accepted

## Context

Hosts need quizzes and history to remain associated across visits. Full accounts (sign-up, passwords, recovery) are outside this project's current scope.

## Decision

Hosts choose a plain string `hostId`. The server stores quizzes, rooms, and history against it. The browser remembers the chosen ID, and a host can enter the same ID on another device.

## Consequences

- The ID is an identifier, not a credential. Anyone who knows it can access and change the host's quizzes, sessions, and active rooms.
- Authentication and authorization checks are intentionally outside the current project scope; the README calls out this limitation in an expandable note.
- Accounts and proper ownership checks can be added later while retaining existing host IDs.
