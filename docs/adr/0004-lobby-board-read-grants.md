# 0004. Lobby board: read grants for the live subscription

**Status:** accepted, 16 December 2026

## Context

Permissions come from Discord roles, which the Worker reads live. Hasura sees only the Nhost JWT, which carries no permissions (auth-design.md). The board must be readable by league admins only, and the browser needs its own subscription to get changes.

## Decision

When the Worker loads the board for a `league_admin`, it upserts the caller's Nhost user into `league_lobby_board_viewers` for 4 hours. The board tables' `user` select permission requires a live row there. The open page renews the grant every 30 minutes (`keep-viewing`, which checks `league_admin` again). If the stream ever sends an empty board, the page reloads it. The `user` role has no insert, update or delete permissions on these tables.

## Consequences

- Live reads without putting permissions in the JWT.
- Someone who loses `league_admin` can't write at once, but can still read until their grant runs out, within 4 hours.
- This pattern can be reused for other staff-only live data.
