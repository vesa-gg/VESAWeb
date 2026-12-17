# 0003. Only players new to a team must be in the League Discord

_Status: accepted (2026-12-17). Feature: signup change requests (core `docs/features/signup-change-requests.md`)._

## Context

Every save of a signup looked all three players up in the League Discord and refused the save if anyone wasn't there. That's right for a new signup. On an edit, it meant one player leaving the Discord blocked every change to the team: a rename, an answer fix, a rank change. When two players left, the team couldn't replace them one at a time, because each save still included the other.

## Decision

- **New signups:** all three players must be in the League Discord, as before.
- **Edits:** only players new to the roster must be in it. A player already on the saved team can stay after leaving, and keeps their saved name (the Worker refreshes the name from Discord when it can).
- **Open requests:** a player the request adds isn't on the team yet, so they count as new. If they leave the Discord before an admin decides, updating the request is refused until they rejoin or are taken out.
- **Approving:** never checks the Discord. The admin page flags a pending request's new players who aren't in the Discord, and the admin decides.
- **Marks:** the edit page marks every player who isn't in the Discord. A player on the saved team gets "they can stay". A player the request adds gets "they need to rejoin". If Discord can't be asked, the pages load without the marks.

The checks live in the Worker (`fillNames` and the signup edit routes). Core doesn't check the Discord.

## Consequences

- A team can always replace a player who left, or change anything else, without that player rejoining.
- A team can keep a player who left on its roster indefinitely. Admins see it only through the edit page's marks and their own checks.
- The Discord bot still checks all three players on every change. It needs the same rule later.
