# Season Discord ID lists on the season admin page

_Status: approved (2026-12-28), not built yet. Small feature: no spec._

This brief covers how the lists look and behave on the website. Who is in each list, who counts as captain and how the IDs are split are core's rules, in its [season Discord ID lists brief](https://github.com/vesa-gg/core/blob/main/docs/features/season-discord-id-lists.md).

## Problem

League admins give a season's captains and players a Discord role with the bot's `/role-assign` command, which takes a list of Discord IDs. Today they build that list by hand from the sheets.

## Users

League admins, on the league season admin page (`/admin/seasons`).

## Requirements

**Must have**

- Each season has a **Role assignment** section, with **Copy captains** and **Copy all players** for each of the three groups: All teams, Accepted teams and Waitlisted teams.
- When a list is too long for one command, it's copied in parts, and the page says how many there are.
- The page lists the players left out because they have no Discord ID.
- The section explains how to use a list: in the League Discord, type `/role-assign`, pick the role, paste the copied list into `user-ids`, and send. A list in parts needs one command per part, with the same role. The bot's reply says how many got the role and lists any that failed. Running it again for someone who already has the role does no harm.

**Nice to have**

- A count before copying ("142 captains, 1 part").

## Non-goals

- Lists per lobby. Those are on the lobby board after a round is published.

## Open questions

None.
