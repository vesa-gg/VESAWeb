# Application review page: sheets, Compare and the application modal

_Status: draft, waiting for approval. The sheets, Compare and the rules below were approved on 2026-12-29 in core's brief and are built on this branch. New here: the full application opens in a modal (today's build opens it as its own page). [Clickable prototype](https://claude.ai/artifact/UnjDw2e73DsiJdRqpke6ww), with made-up teams, from before the modal._

This brief covers how the page looks and behaves. What a review is, who may do it, how the average previous division is worked out and what core sends are in core: the [application review spec](https://github.com/vesa-gg/core/blob/main/docs/specs/application-review.md) and [brief](https://github.com/vesa-gg/core/blob/main/docs/features/application-review-spreadsheet.md).

## Problem

Reviewers decide which teams are a good fit for the league, and compare teams by skill. Both mean looking across many teams at once (about 160 so far this season, and that can grow), but the live page shows one application at a time, so they work in a separate sheet.

## Users

Application reviewers, as today.

## Requirements

**The sheets**

- **Two sheets replace the sidebar list**, one row per team, in any order of use. The page opens on the sheet last used on that device. Any heading with something to sort by sorts its sheet.
  - **Who gets in:** most returning players first, then signup order. Shows returning players, signup order, scheduling conflicts, notes, comments, status, and the players with their previous divisions.
  - **Compare skill:** strongest average previous division first. Shows that average (to one decimal), each player with their previous division, rank and Overstat link, notes, comments, returning players, expected division and status.
- **Choose columns.** Every signup detail and every question on the season's form can be a column. Each sheet's choices are remembered on that device, and "Back to default" undoes them.
- **Rows stay short:** the first three lines of the note and the two newest comments. "Show all" opens up that row.
- **Comments** can be read and added on a team's row. "Only my comments" hides everyone else's comments, not the teams.
- **Notes and status** show in the sheet but are changed only in the full application, with a Save button. Saving a note counts as a review, so a quick note from the sheet would clear "changed since review" without anyone reading the change.
- **Warnings** show as small labels under the team name: "changed since review", "open change request", "player on two teams", "late signup" and "revisit after placements".
- **Filters:** the live page's filters and search stay, plus number of returning players. Search also covers notes and comments. "Hide rejected teams" is off by default and remembered on the device.
- **Neither the affinity score nor ELO is shown.**

**Compare**

- Tick teams on either sheet and see them side by side. The Compare button stays in view above the sheet. On Compare skill, "Ticked teams first" is on by default.

**The full application**

- **It opens in a modal** when a reviewer clicks a team name, over the sheet or the comparison. The sheet stays as it was underneath: sort, filters, ticks and scroll.
- It nearly fills the window: answers scroll on the left; status, note and comments stay in view on the right. On a phone it fills the screen, in one column.
- It closes with an X, Escape, a click outside it, or the browser's Back button.
- **Previous and Next** go through teams in the sheet's current order without closing it. They aren't shown when it was opened from Compare.
- A reviewer can comment on a particular answer.

## Non-goals

- Saving column choices to a reviewer's account.
- Placement results from Overstat. For now there's a link per player.
- Seeing who else is reviewing a team.

## Rules and edge cases

- **Unsaved work:** closing the modal by any route, or moving to another team, asks first if there's an unsaved status, note or comment.
- **Links and Back:** each application keeps its own address. Opening one directly, such as from the lobby board, or reloading, shows the sheet with the modal open. Closing it then leaves the sheet, not the page before it. Previous and Next change the address without adding to the Back history, so one Back always closes the modal. Cmd-click or Ctrl-click opens a team in a new tab.
- **Keyboard and screen readers:** focus moves into the modal, stays there, and returns to the team name. The page behind doesn't scroll.
- **Rows don't jump.** Ticks and other people's changes update a row where it is, also under the modal. Rows move only when the reviewer opens a sheet, sorts or filters. A new team is added at the bottom until then.
- **A team that drops while its application is open:** the modal stays open and says so, and nothing more can be saved.
- **A row a filter hides after a save** doesn't close the modal. Closing it puts the focus on the sheet.
- **Ticks** stay while sorting, filtering, switching sheets and opening applications, and are cleared by a reload or a change of season. A ticked team that a filter hides is still compared. One that drops is unticked, and the page says so. A wide comparison scrolls sideways.
- **A half-written comment** survives live updates and sorting, and stays with an error message if saving it fails.
- **Two reviewers saving the same team:** the second save is refused and keeps what they typed.
- **A comment on an answer** is an ordinary comment that starts with the question.
- **A follow-up question a team wasn't asked** is blank in the sheet and left out of the full application. Compare shows "Not asked", only if another team there was asked it. A skipped optional question shows "No answer".
- **Saved columns that a season's form doesn't have** are skipped. If the browser can't save choices, the defaults show.
- **On a phone** the sheet scrolls sideways, with the team name staying in view.

## How we'll know it works

- Unit tests for sorting, filters, columns and opening and closing the modal.
- In Chrome with 300 made-up teams, at desktop and phone width: two reviewers with the same team open, a failed save, keyboard only, a direct link, and every way of closing with unsaved work.

## Open questions

None.
