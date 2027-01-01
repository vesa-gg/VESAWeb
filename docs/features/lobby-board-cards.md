# Lobby board: clearer cards and the review modal

_Status: approved (2027-01-01)._

## Problem

Cards spell out labels that could be short, and leave out what admins need when they sort: scheduling conflicts, which matter most for the final divisions, and how many players are returning. Reading a team's application opens a new tab, away from the board.

## Users

League admins on the lobby board. Opening a review needs the application reviewer permission, as today.

## Requirements

**Cards**

- **Status** is one word: Pending, Accepted, Waitlisted or Rejected. Only the board changes; the review page and the teams' own page still say "Pending review".
- **Previous divisions** are written "Div 5".
- **Player names** link to the player's Overstat page, in a new tab. A name longer than 8 characters is cut to 8 and "…", with the full name on hover and for screen readers. A player without an Overstat link shows as plain text, cut the same way; pressing, tapping or reaching a cut one with the keyboard shows the full name. Search and the export still use the full names, and a card can still be dragged by a name.
- With a mouse, a team's name can be selected to copy it. Dragging it still moves the card.
- **Returning players** show as a symbol and a count, "↩ 2", with "2 returning players" on hover and for screen readers. It's always there, so a team with nobody returning shows "↩ 0". Counted as on the review page: players with a previous division.
- **Scheduling conflicts** show the team's own words on one line in yellow, with a calendar icon and the full text on hover. A team with an open schedule shows nothing.

**Moving a team without dragging**

- **Each card's move menu is a button** that says where the team is, like "Lobby 1 ▾", and opens a short menu. Nothing moves until an entry is chosen with a click, a tap or Enter, so arrowing through it never moves a team.
- **"Move up" and "Move down"** change the team's place in its lobby by one. The menu stays open so they can be pressed again, and says the new place, "3rd of 18". They're greyed out at the top and bottom, and aren't there for a team that isn't in a lobby.
- A team that was rejected or dropped after it was put in a lobby has no "Move up" or "Move down" in its menu. It can only be moved back to its list.
- **The lobbies and the team's list** follow. Choosing one moves the team to the bottom of that lobby, or back to its list, and closes the menu, as today.
- While searching, Move up and Move down go past the next team shown, and hidden teams keep their places, as when dragging.
- Each move shows in Activity and can be undone. Escape or a click elsewhere closes the menu. It isn't there when a card can't be dragged: in a published round, or while someone else is moving the team.
- The menu stays next to its button while the board scrolls, and closes once the button is scrolled out of sight.

**Review modal**

- **"Review" opens the review page's modal over the board** instead of a new tab. It's the same modal, not a second one, so it looks and works the same in both places.
- Previous and Next go through the teams in the same lobby or list that the search shows.

**Search**

- "Find a team or player" narrows the cards in the lobbies as well as the lists.
- A lobby where no team matches shows "No match". An empty lobby still says "Drop teams here".
- A lobby's team count and average ELO still cover all its teams, so it still shows whether there's room.
- Teams can still be dragged. A team dropped next to another lands next to it, and hidden teams keep their places.

What core sends the board is in core's brief, `docs/features/lobby-board-sorting-aids.md`.

**Scrolling sideways**

- **A scrollbar for the lobbies stays at the bottom of the screen** while any part of them is in view, so it's always visible without scrolling down the page. It's thicker and brighter than the site's other scrollbars.
- **‹ and › buttons** at its ends move the board one lobby at a time. Each is greyed out when there's nothing more that way.
- **The left and right arrow keys** do the same. They're ignored while typing, in a dropdown or with the review modal open, where they keep their usual job.
- **Dragging a card near the left or right edge** scrolls the lobbies that way, so a team can be dropped in a lobby that was off screen.
- None of this shows when every lobby fits on the screen. On a phone, swiping works as today, and the bar and buttons show too.

## Non-goals

- Working out from the team's text which nights clash with a division. It's free text, and a wrong guess could put a team in the wrong division.
- Showing the other new fields on the card, apart from the Overstat links.
- Changing the CSV export.

## Rules and edge cases

- The board stays live behind the modal. If the open team is moved, the modal stays open.
- On a phone there's no hover, so tapping the conflict line shows all of it.

## Order

All of it is part of the lobby board, in the same PR:

1. Move to core 0.17.0, which sends the board everything.
2. The cards.
3. Move the modal out of the review page so both pages use it, then open it from the board. The review page is tested again too.

## Testing

Unit tests, then Chrome with made-up teams: long conflict text, 0 to 3 returning players, and reviewing from both pages.

## Open questions

None. The conflict text starts on the card, and may change once admins have tried it.
