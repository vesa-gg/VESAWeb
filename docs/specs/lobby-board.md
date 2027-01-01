# Spec: the lobby board page

How the page at `/admin/lobbies` differs from what core allows. The rules for the board are core's, in its [lobby board spec](https://github.com/vesa-gg/core/blob/main/docs/specs/lobby-board.md).

- **ELO and the "Seed by ELO" button are hidden for now**, because players' ELO isn't in the database yet. While `lobbySeedByElo` is off, the board shows no ELO anywhere: not on cards, in lobby averages, in the waitlist hint or in the export. Turning the flag on brings all of it back.
- **"Seed by previous division" is always shown**, to every league admin, while the round is a draft. It asks first, then says how many teams it sorted, how many didn't fit and how many with no returning players are left to place by hand.
- **The search box stays at the top of the team lists** while they scroll. It narrows the lobbies as well as the lists; a lobby where no team matches shows "No match". A lobby's count and average still cover all its teams. A team dropped next to another lands next to it, and hidden teams keep their places.
- **Cards** use short labels: "Pending" instead of "Pending review", and "Div 5". A return arrow with a number is how many players are returning, 0 included; hovering says "2 returning players" right away. A team's scheduling conflicts show in yellow in its own words, on one line; hovering shows all of it, and so does a click or tap. An open schedule (blank, "Open", "None" and the like) shows nothing.

## Reviewing from the board

Review on a card opens the review page's own modal over the board, for people with `league_application_reviewer`. It works as on the [review page](application-review.md#the-full-application), except:

- **Previous and Next** go through the teams in the open team's lobby or list, in the order shown, skipping teams without an application and teams the search hides. If the team is moved, the modal stays open and follows it to its new lobby.
- **The board stays live behind it**, and a saved review shows on the card at once.
- **Its address** is the board's with `&team=`. Back closes it, and so does everything else that closes it on the review page.
- **Unsaved text:** closing the modal, changing the season or leaving the page asks first. Opening another round keeps the modal and what's written in it.
