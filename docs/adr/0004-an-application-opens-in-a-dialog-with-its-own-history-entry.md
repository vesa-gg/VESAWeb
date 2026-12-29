# 0004. An application opens in a browser dialog with its own history entry

_Status: accepted (2026-12-29). For the [application review page](../features/application-review-spreadsheet.md)._

## Context

On the review page, a team's full application opens in a modal over the sheet. It has its own address, the browser's Back button closes it, and closing asks first if something is unsaved. The site had no modal to reuse.

## Decision

- **The modal is the browser's own `<dialog>`**, opened with `showModal()`. The browser keeps the focus inside, puts it above everything else and makes the page behind unreachable.
- **It never closes itself.** Escape, a click outside and a phone's back gesture ask the page to close it, so there's one place that checks for unsaved work. The question is the browser's `confirm()`, as elsewhere on this page.
- **There's always an entry for the page without the application before it in the history.** Opening a team from the sheet adds an entry. Previous and Next replace it. Opening an application's address directly puts the sheet's entry in first. So Back closes the modal every time, and closing it any other way goes back too, which leaves nothing in the history to open it again. A mark in the entry's history state (`overPage`) says the entry before it is there, and survives a reload.

## Alternatives considered

- **Angular CDK's dialog:** does the same, for a new dependency.
- **A `div` with `role="dialog"`:** we'd have to write the focus and background handling the browser already does.
- **Closing by moving forward to the sheet's address:** simpler, but then Back reopens the application just closed.

## Consequences

- After opening an application from a link in the same tab, Back shows the sheet first, and a second Back returns to where the link was.
- `ApplicationModalComponent` can be reused for other pages. The history part is in the review page.
- jsdom has no `showModal()`, so unit tests stub it, and focus has to be tried in a real browser.
