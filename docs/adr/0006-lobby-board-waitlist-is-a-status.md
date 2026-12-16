# 0006. Lobby board: the waitlist is the application's status

**Status:** accepted, 16 December 2026

## Context

The league keeps a waitlist to restock lobbies when teams drop. Waitlisted teams sometimes play a placement day so the admins can judge them. So "on the waitlist" can't mean "not placed in a lobby".

## Decision

The waitlist is the application's review status (`waitlisted`), the same field the review page sets. Waitlisted teams are eligible for the board. Unplaced waitlisted teams are listed under Waitlist, and placed ones keep a Waitlist badge. Any `league_admin` can move a team between accepted and waitlisted from the board; core changes it only from the status the board showed and logs it on the round.

## Consequences

- Placement and status are independent: a team can play a placement day while waitlisted.
- The board and the review page share one source of truth. A review saved from an older copy sees `reviewed_at` move and is told the application changed.
- Seed by ELO uses accepted teams only, so the waitlist stays the admins' call.
