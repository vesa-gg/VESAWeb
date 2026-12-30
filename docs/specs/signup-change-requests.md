# Spec: the signup change request pages

_Status: built, except [edits after the season starts](#not-built-yet-edits-after-the-season-starts) and the [proposal](#proposed-keep-a-draft-on-the-edit-page)._

What the website shows a team that changes its signup, and the admins who decide its requests. Who can change what and when, what a request does and who can decide it are core's rules, in its [signup change requests spec](https://github.com/vesa-gg/core/blob/main/docs/specs/signup-change-requests.md). These pages follow them and don't repeat them.

## My Application (`/league/application`)

Each of the player's applications says what a change does now, with the button that fits:

| What the team can do | Button |
|---|---|
| Save changes itself, until the deadline shown | Edit Application |
| Send a request | Request a Change |
| Change or withdraw its open request, once the season has started | View Your Request |
| Nothing: the page says why | View Past Requests, if it has any |

If admins have already reviewed the application, the page says that a change sends it back to pending review.

## The edit page (`/league/signup/edit/:teamId`)

- **At the top,** the page says whether changes save straight away (and until when) or go to League admins as a request. That's because the priority deadline has passed or, for a team with an open request, because the season has started. If changes are closed, it gives the reason instead of the form. If the season starts while a team with no open request has the page open, it says that changes are closed, and what the team typed stays.
- **An open request** shows who sent it and when, with **Withdraw Request**. The form shows the requested version, and the page says that changing it again replaces the request.
- **Earlier requests** are in a list that opens, each with its outcome, dates and any note from the admin.
- **The review warning:** when saving would send a reviewed application back, the page says so at the top. On the last step the team has to tick "Admins have already reviewed this application. I understand that saving these changes sends it back to pending review, and admins will see what changed."
- **A player who isn't in the League Discord** is marked under their name: "They can stay on the team, but anyone you add in their place must be in it" on the saved team, or "They need to rejoin it before they can be added to the team" when the open request adds them.
- **A player on another team:** saving shows who and which team, with **Go Ahead Anyway**.
- **Afterwards** the page says "Changes Saved" or "Request Sent", and what happens next.

## Signup change requests, for admins (`/admin/signup-requests`)

- Called "Signup change requests" in the menu and as the page's heading.
- Filters by season and by status: waiting (the default), approved, denied, withdrawn or all.
- Each request shows the team, who sent it and when, and a table of the changed fields: before and requested. If the signup has changed since, it's marked "Out of date" and the table also shows the signup now.
- Warnings on a waiting request: it can only be denied because it's out of date or the team is gone, a new player isn't in the League Discord, or a player is on another team.
- **Approve** and **Deny**, with an optional note for the team. If a decision fails, the reason shows on the request.

## Not built yet: edits after the season starts

Core's [approved change](https://github.com/vesa-gg/core/blob/main/docs/specs/signup-change-requests.md#approved-change-edits-after-the-season-starts) needs this here:

- My Application decides "edit" from the priority deadline alone, so it needs core's edit mode after the season starts.
- My Application and the edit page explain a direct save by "until the priority deadline" and a request by "the priority deadline has passed" or "the season has started", which won't fit direct saves or new requests after the start.
- **What a change does switches while the team is editing:** the page keeps the form as typed, says what will happen now, and saves or sends it once the team confirms. The team doesn't have to reload.
- **Editing closes while the team is editing:** the page gives the reason, and what the team typed stays on it.
- **After a "reload and try again",** the page shows what a change does under the new status.

## Proposed: keep a draft on the edit page

When a save is refused with "reload and try again" (a teammate saved, or a reviewer decided), reloading refills the form from the saved signup, so the team loses what it typed. New signups already keep a draft in the browser tab; the edit page should too. After the reload, it should show what changed on the saved signup since the draft was started, so sending the draft doesn't quietly undo a teammate's edit. As with new signups, a draft only comes back for the player who wrote it, and signing out clears it.
