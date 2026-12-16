# 0001. Lobby board: Hasura rows and subscriptions, not a CRDT

**Status:** accepted, 16 December 2026

## Context

Several admins sort the same board of about 40 to 100 teams at once. A CRDT (Yjs or json-joy) would merge concurrent edits and allow live cursors and offline editing. It also needs a sync server to host, and a step that saves the document back to Postgres.

## Decision

Each placement is a Postgres row, written through the Worker and core. Browsers get changes from a Hasura subscription. Concurrent work is handled by small writes (ADR 0002) and short holds (ADR 0003).

## Consequences

- There's nothing new to host. Everything uses Nhost, the Worker and core, which we already run, and every write goes through core's permission checks.
- No live cursors, no undo shared across admins, and no offline editing. Undo is per move, from the audit log.
- If those are ever needed, the board can become one CRDT document that is saved to these tables when it's published.
