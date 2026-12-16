# 0003. Lobby board: short-lived holds while dragging

**Status:** accepted, 16 December 2026

## Context

The one real conflict is two admins moving the same team at the same moment.

## Decision

Starting a drag claims the team in `league_lobby_claims` for 30 seconds. The claim is one upsert that only overwrites a lapsed claim or the actor's own, so exactly one admin wins a race. Anyone else's move of a held team gets a 409, and the board shows who holds it. A move releases the claim, and a claim left by a closed tab lapses on its own. Seeding is refused while someone else holds a team. Publishing clears all claims.

## Consequences

- No locks to clean up, and no lost moves.
- A drag that outlasts 30 seconds can lose its hold. The move still saves unless someone else took the team meanwhile.
