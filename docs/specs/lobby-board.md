# Spec: the lobby board page

How the page at `/admin/lobbies` differs from what core allows. The rules for the board are core's, in its [lobby board spec](https://github.com/vesa-gg/core/blob/main/docs/specs/lobby-board.md).

- **The "Seed by ELO" button is hidden for now**, because players' ELO isn't in the database yet. The `lobbySeedByElo` feature flag brings it back.
- **"Seed by previous division" is always shown**, to every league admin, while the round is a draft. It asks first, then says how many teams it sorted, how many didn't fit and how many with no returning players are left to place by hand.
- **The search box stays at the top of the team lists** while they scroll.
