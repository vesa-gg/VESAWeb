# Lobby sorting board

**Status:** built, not released. Core `feature/lobby-sorting-board`, VESAWeb `feature/lobby-sorting-board`. Page `/admin/lobbies`, behind `features.lobbyBoard` (on for dev, off for prod).
**Agreed with:** Jacob, 16 December 2026, after a requirements gap check.

## Purpose

Sorting accepted teams into lobbies by skill is the most time-consuming part of a season's setup. Several league admins do it together, so the board is shared and live: everyone sees each move as it happens.

During placement days, the groups of 20 are called **lobbies**. This distinguishes them from the season's final **divisions**. Lobby 1 is the strongest and lobby N the weakest.

## Rules

| Area | Decision |
|---|---|
| What it sorts | One board per season for placement lobbies. A separate stage for final divisions is an open question (below). |
| Lobby size | 20 teams, an Apex custom lobby. A fuller lobby shows a red count but isn't blocked. Seed by ELO defaults to 20 per lobby. |
| Who is on the board | Teams that haven't dropped, and, when the season has an application form, whose application is **accepted**. A placed team that later drops or loses acceptance stays where it is, flagged red, until an admin moves it. |
| Skill shown | Combined ELO of the three players (signup ELO, else current), scaled up when a player has none (shown with `~`). Also each player's previous division and the reviewers' fit score. Scrim MMR is staff-only and is left for later. |
| Sorting | Any `league_admin`. Drag a card, or use the card's move menu (keyboard and touch). |
| Publish and reopen | Head of League only (`manage_seasons`), as the final say. Publishing freezes the board for everyone. Reopen makes it a draft again. |
| Players and captains | Can't see the board, and publishing makes nothing public. |
| Late changes | A drop or a team coming off the waitlist after publishing: reopen, move, republish. The log keeps the history. |
| Downstream | Publishing doesn't touch the Rosters sheet, Discord roles or the site. **Export** copies one lobby or all of them (lobby, seed, team, ELO, players and Discord IDs) for pasting into Sheets, or downloads a CSV. |
| Announcements | None for now. |

## How it works

- **Placements** are rows (team, lobby, fractional rank). See ADR 0002.
- **Holds:** a team is held for 30 seconds while someone drags it. Others see "Alice is moving this" and can't move it. A hold left by a closed tab lapses on its own. See ADR 0003.
- **Live updates:** a Hasura subscription. The browser reads with a 4-hour grant that the Worker gives after checking `league_admin`, and the page renews it every 30 minutes. See ADRs 0001 and 0004.
- **Writes** go only through the Worker (`/api/admin/league/lobby-board/*`) and core's `LobbyBoardService`, which checks permissions on every call.
- **Audit log:** every move, undo, seed, lobby-count change, publish and reopen. A move can be undone while the team is still where that move left it.
- **Seed by ELO** replaces the draft with eligible teams sorted by combined ELO, as a starting point.

## Failures and edge cases

| Case | Behaviour |
|---|---|
| Two admins grab the same team | One upsert decides. The other is told who holds it. |
| Two moves race | Each writes only its own team. If a neighbour moved meanwhile, the team lands next to the other neighbour, or at the bottom. |
| A move races a publish | A database trigger refuses writes on a published board. The mover gets a 409. |
| The connection drops | The page shows "Reconnecting" and reloads the board every 10 seconds until the stream is back. |
| Read access lapses (laptop slept) | The stream sends an empty board, and the page reloads, which grants access again. |
| Someone loses `league_admin` | Writes are refused at once. Reads stop when their grant runs out, within 4 hours. |
| Removing a lobby with teams in it | Refused. Move them out first. |
| A team with no ELO | Sorted last by Seed by ELO, and shown as "—". |
| Rank gaps run out | That lobby is renumbered in the same transaction. |

## Testing and rollout

1. Core and site unit tests: 490 and 101, all passing. End to end against a real Hasura v2.38 and Postgres 14, with two admins in Chrome.
2. Merging core applies the migration to production Nhost. It only adds tables.
3. Release core and bump `@vesa-gg/core` in VESAWeb. On dev.vesa.gg, sign in as a league admin and check that the Live dot turns green.
4. Sort S16 on dev as a draft, then turn `lobbyBoard` on for prod.

## Open questions

- **Final divisions:** should the board also sort final divisions after placement days, as a second stage per season? Adding that before the core migration ships is cheap; after, it's a migration.
- **Named divisions** (such as Pinnacle) are numbers for now.

## Later

- Write the Rosters sheet "DIV n" tabs and assign Discord lobby or division roles from a published board.
- Scrim MMR as an extra skill signal.
- Live cursors and shared undo, if they're ever needed. This would mean a CRDT (ADR 0001).
