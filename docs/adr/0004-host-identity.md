# ADR-0004: Anonymous host identity for now

Status: accepted

## Context

Hosts need to keep quizzes between visits, but accounts (sign-up, passwords or OAuth, recovery) are a large feature unrelated to the game.

## Decision

A host is an anonymous identity created on first use: `POST /api/hosts` returns a random token, stored hashed on the server and kept by the browser. Quizzes belong to that host. JSON export and import are the portability and backup path: moving to another browser or device means exporting and importing.

## Consequences

- No sign-up friction, and nothing personal is stored.
- Clearing browser storage loses access to saved quizzes unless they were exported. The UI must say so.
- A leaked token is full access to that host's quizzes, so tokens are high-entropy and never put in URLs that get logged.
- Accounts can be added later by attaching an account to an existing host identity.
