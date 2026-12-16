# 0005. Lobby board: a board per round

**Status:** accepted, 16 December 2026

## Context

Placement days run in rounds. After each day, teams move between lobbies by their results, then the last round sets the final divisions. Head of League may use a different lobby count on different days. Admins want to see what a past day looked like.

## Decision

`league_lobby_boards` has one row per (season, round), with a kind (`placement` or `divisions`), a label and its own lobby count and status. Placements, holds and log entries belong to a board, not a season. Head of League starts the next round once the latest one is published: core copies its placements and lobby count into a new draft board in one insert. Only the latest round can be reopened, and nothing comes after the final divisions.

## Consequences

- Each day is kept as it was published, and the log reads per day.
- A change to an earlier day doesn't reach later days, which is why only the latest round reopens.
- Copying a round writes one row per placed team (about 160), once per day.
- The page reads two streams: the round on screen and the season's list of rounds.
