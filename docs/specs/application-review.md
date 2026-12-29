# Spec: the application review page

_Status: built, not yet released. Brief: [the review sheets, Compare and the application modal](../features/application-review-spreadsheet.md). ADRs: [0003](../adr/0003-live-review-list-is-relayed-by-the-worker.md), [0004](../adr/0004-an-application-opens-in-a-dialog-with-its-own-history-entry.md)._

What the page at `/admin/applications` shows and does, beyond the brief. The rules for reviews, comments, flags, late signups and permissions are core's, in its [application review spec](https://github.com/vesa-gg/core/blob/main/docs/specs/application-review.md); this page follows them and doesn't repeat them.

## Getting there

- A link in the account menu for reviewers, behind the `adminApplications` feature flag.
- The season picker opens on the season whose signups are open, otherwise the newest.
- Each team on the lobby board links to its review, with that season and team already open. It opens in a new tab, so the board stays where it was. Someone without `league_application_reviewer` doesn't see the link.

## The sheets

- **Filters:** review status (with counts), when it signed up, number of returning players, the placements flag, "changed since review", "open change request", "player on two teams", and the answer to any choice or multi question.
- **Search** covers team names, player names, players' previous team names, the team's three signup answers (Competitive Experience, Scheduling Conflicts and Anything Else?), answers to the form's questions (including option labels), notes and comments.
- **Sorting:** by any column with something to sort by. Nothing sorts by the affinity score.
- **Flags** show in the sheet and in the application: late signup, changed since review, open change request, player on two teams and revisit after placements.
- **Average previous division** shows to one decimal but sorts on the exact value. Ties go in signup order. Teams without one sort last.

## The full application

- **Team and players come first**, because they're entered on the signup form's own first step: how many are returning players, each player's Rank, Previous VESA Division, Previous Season Team Name, Platform and Overstat link, and the three signup answers under the names the signup form uses. Then the answers in form order, with follow-ups shown only when their condition is met.
- **Neither the affinity score nor ELO is shown**, though core sends both. Saving a review sends the stored score back unchanged, so none is lost.
- **One timeline**, oldest first: the submission, the team's changes, reviews, flag changes and comments. A deleted comment shows "Comment deleted" with its author and both times.
- **Answers and the review on screen don't change while the reviewer reads.** If the team edits, someone else saves or a roster change is approved, the page says what changed ("The team edited their answers", "Alex saved a review") and offers Reload. Unsaved text is kept across the reload.
- **An open change request** shows what it would change, who sent it and when. It's read-only here.
- **A player on two teams:** names the player and the other team, shows both teams' review status, and opens the other team's application if it has one.
- **Taking back a rejection** that puts a player on two teams: the page names the player and the other team, and saves once the reviewer confirms.
- **A team that drops while it's open:** it leaves the sheet, the page says so, and the review and comment forms go.

## Live updates

- The Worker relays the live list, because the browser can't subscribe to Hasura itself: permissions come from Discord roles, which Hasura doesn't know, and the admin secret stays in the Worker.
- The page loads every comment of the season once. The live list carries no text: when a team's `commentsChangedAt` moves, the page loads that team's comments again; when its `reviewedAt` moves, that application, for its note.
- If the connection drops, the page says so, in the modal too, and keeps retrying. Nothing is lost, since core checks every save.
