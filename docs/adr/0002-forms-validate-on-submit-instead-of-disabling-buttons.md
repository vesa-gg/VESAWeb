# 0002. Forms check on submit instead of disabling their buttons

_Status: accepted (2026-12-16)._

## Context

The league signup disabled its Next and Submit buttons until every field was valid. While testing the application edit page, Next stayed greyed out with no reason given: two Overstat link fields further down the page were empty. A real team would get stuck the same way.

A disabled button can't be focused, explains nothing, and screen readers often skip it. The accessibility community broadly agrees on the alternative (GOV.UK Design System, WebAIM, Adrian Roselli's "Don't Disable Form Controls").

## Decision

Every form on the site follows these rules:

- **Never disable a submit, Next or Save button because the form is incomplete.** Disabling it only while a request is in flight ("Saving…") is fine, to stop double submits.
- **Check when the button is pressed.** If anything needs fixing, don't go on.
- **Show an error summary at the top** of the form or step: "There is a problem" or "There are N problems", with one link per problem that focuses its field. Move focus to the summary so keyboard and screen reader users hear it.
- **Mark each field inline** with a short message saying what to do ("Enter a team name", "Pick player 2's rank"). Give the field a red border and `aria-invalid`.
- **Don't show errors before the first attempt.** Errors appear once the person presses the button, then update live as fields are fixed, and clear when they go back a step or the form resets.
- **Messages say what to do, in plain words.** Name the field or player, and don't use codes.

The league signup and application edit page (`LeagueSignupComponent`, `ApplicationQuestionsComponent`) are the reference implementation: `problems()` lists a step's problems with the id of the field to focus, and `fieldProblem(id)` gives the inline message.

## Alternatives considered

- **Keep disabled buttons and add a hint underneath:** better than nothing, but the button still can't be focused, and the hint has to repeat every rule anyway.
- **Validate every field live from the start:** this greets people with a red form before they've typed anything.
- **Browser-native validation (`required` bubbles):** it's inconsistent across browsers, shows one problem at a time, and can't express rules like "three different players".

## Consequences

- People always find out what's missing, wherever it is on the page.
- Each form needs a function that lists its problems with field ids. That's a little more code than a `[disabled]` binding.
- Only the league signup and application edit form follow this so far. Other forms (admin season setup, admin pages) move to it later, tracked separately.
