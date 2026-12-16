# Lobby sorting board

**Status:** built, not released. Core `feature/lobby-sorting-board`, VESAWeb `feature/lobby-sorting-board`. Page `/admin/lobbies`, behind `features.lobbyBoard` (on for dev, off for prod).
**Agreed with:** Jacob, 16 December 2026, after a requirements gap check and a follow-up on lobby counts, rounds and the waitlist.

## Purpose

Sorting teams into lobbies by skill is the most time-consuming part of a season's setup. Several league admins do it together, so the board is shared and live: everyone sees each move as it happens.

During placement days, the groups of 20 are called **lobbies**. This distinguishes them from the season's final **divisions**. Lobby 1 is the strongest and lobby N the weakest.

## Rules

| Area | Decision |
|---|---|
| Rounds | A season is sorted in rounds: placement day 1, 2, and so on, then the final divisions. Each round is its own board. A new round starts as a copy of the published round before it, and admins move teams by that day's results. Earlier rounds stay as a record. See ADR 0005. |
| Lobby count | Head of League sets it (`manage_seasons`), per round. It carries over to the next round and can then be changed. The board only suggests: placement day 1 starts with one lobby per 20 accepted teams, and the count control shows a table of counts with spots and teams left waiting. It isn't computed, because the league keeps a healthy waitlist (last season: about 185 signups, 8 lobbies). |
| Lobby size | 20 teams, an Apex custom lobby. A fuller lobby shows a red count but isn't blocked. |
| Who is on the board | Teams that haven't dropped and, when the season has an application form, whose application is **accepted** or **waitlisted**. Pending and rejected teams are listed apart, not sortable. A placed team that later drops stays where it is, flagged red, until an admin moves it. |
| Waitlist | Is the application's status, not "not placed". A waitlisted team can be placed in a lobby, to fill a spot or to be evaluated on a placement day, and keeps its Waitlist badge there. Any `league_admin` can move a team between accepted and waitlisted from its card. This changes the application's review status, the same field the review page sets. See ADR 0006. |
| Filling a spot | Pick from the waitlist by skill match to the lobby that needs a team, not by waitlist order. A waitlisted card shows the lobby whose average ELO is closest ("Near L3") once ELO is known. |
| List order | Unsorted and Waitlist are in **signup order**, not by ELO, because ELO often isn't filled in when sorting starts. |
| Skill shown | Combined ELO of the three players (signup ELO, else current), scaled up when a player has none (shown with `~`). Also each player's previous division and the reviewers' fit score. Scrim MMR is staff-only and is left for later. |
| Sorting | Any `league_admin`. Drag a card, or use the card's move menu (keyboard and touch). **Seed by ELO** fills the set lobbies with accepted teams by combined ELO, 20 to a lobby. Accepted teams that don't fit stay unsorted, and waitlisted teams stay on the waitlist. |
| Publish, reopen, next round | Head of League only. Publishing freezes the round for everyone. Only the latest round can be reopened. The next round can start only once the latest is published, and nothing comes after the final divisions. |
| Players and captains | Can't see the board, and publishing makes nothing public. |
| Late changes | A drop or a team coming off the waitlist after publishing: reopen, move, republish. Moving a team between accepted and waitlisted works on a published round too, since it changes the team, not the lobbies. The log keeps the history. |
| Downstream | Publishing doesn't touch the Rosters sheet, Discord roles or the site. **Export** copies one lobby or all of them (lobby, seed, team, ELO, players and Discord IDs) for pasting into Sheets, or downloads a CSV. |
| Announcements | None for now. |

## How it works

- **Placements** are rows (round's board, team, lobby, fractional rank). See ADR 0002.
- **Holds:** a team is held for 30 seconds while someone drags it. Others see "Alice is moving this" and can't move it. A hold left by a closed tab lapses on its own. See ADR 0003.
- **Live updates:** Hasura subscriptions to the round on screen and to the season's list of rounds, so a round another admin starts shows up as a banner. The browser reads with a 4-hour grant that the Worker gives after checking `league_admin`, and the page renews it every 30 minutes. See ADRs 0001 and 0004.
- **Writes** go only through the Worker (`/api/admin/league/lobby-board/*`) and core's `LobbyBoardService`, which checks permissions on every call.
- **Audit log** per round: start, move, undo, seed, lobby-count change, waitlist, accept, publish and reopen. A move can be undone while the team is still where that move left it.

## Failures and edge cases

| Case | Behaviour |
|---|---|
| Two admins grab the same team | One upsert decides. The other is told who holds it. |
| Two moves race | Each writes only its own team. If a neighbour moved meanwhile, the team lands next to the other neighbour, or at the bottom. |
| A move races a publish | A database trigger refuses writes on a published round. The mover gets a 409. |
| Two starts of the next round at once | The round number is unique per season: one wins, the other gets "Someone else started the next round first". |
| An application changed on the review page meanwhile | Waitlist or Accept on the board changes it only from the status the board showed, else asks to reload. |
| The connection drops | The page shows "Reconnecting" and reloads the round every 10 seconds until the stream is back. |
| Read access lapses (laptop slept) | The stream sends an empty board, and the page reloads, which grants access again. |
| Someone loses `league_admin` | Writes are refused at once. Reads stop when their grant runs out, within 4 hours. |
| Removing a lobby with teams in it | Refused. Move them out first. |
| A team with no ELO | Sorted last by Seed by ELO, shown as "—", and gets no "Near" hint. |
| Rank gaps run out | That lobby is renumbered in the same transaction. |

## Testing and rollout

1. Core and site unit tests: 511 and 105, all passing. End to end against a real Hasura v2.38 and Postgres 14: the API (rounds, count, waitlist, races, permissions) and two admins in Chrome (live waitlist moves, count table, publish, next round banner).
2. Merging core applies the migration to production Nhost. It only adds tables.
3. Release core and bump `@vesa-gg/core` in VESAWeb. On dev.vesa.gg, sign in as a league admin and check that the Live dot turns green.
4. Sort S16 on dev as a draft, then turn `lobbyBoard` on for prod.

## Open questions

- **Named divisions** (such as Pinnacle) are numbers for now.
- **How results move teams between days** is by hand. Promotion and relegation from scores could be a later helper.

## Later

- Write the Rosters sheet "DIV n" tabs and assign Discord lobby or division roles from a published round.
- Scrim MMR as an extra skill signal.
- Live cursors and shared undo, if they're ever needed. This would mean a CRDT (ADR 0001).
