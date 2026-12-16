# 0002. Lobby board: fractional ranks

**Status:** accepted, 16 December 2026

## Context

Order inside a lobby matters. With integer positions, moving one team rewrites every team below it, so two admins working in the same lobby overwrite each other.

## Decision

`league_lobby_placements.rank` is a double. A team dropped between ranks 1024 and 2048 gets 1536, so a move writes only the team that moved. The client sends the neighbours it dropped between (`afterTeamId`, `beforeTeamId`), not a rank. If the first neighbour has moved, the team goes next to the second, then to the bottom. When the gap is too small to split (below 1e-6), that one lobby is renumbered in steps of 1024 in the same transaction.

## Consequences

- Concurrent moves in one lobby don't conflict.
- Ties are ordered by team id, so every browser shows the same order.
