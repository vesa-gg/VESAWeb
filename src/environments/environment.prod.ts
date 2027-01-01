// Prod: vesa.gg (`npm run build`). Dev and local use environment.ts.
export const environment = {
  production: true,
  nhost: {
    subdomain: 'bsgzgiiagytbnyqsvebl',
    region: 'us-east-1'
  },
  discord: {
    inviteUrl: 'https://chat.vesa.gg/league'
  },
  features: {
    // /players: top 100 rated players this Apex season (public/data/elo/leaderboard.json).
    playersLeaderboard: false,
    // Player profile pages (/players/:id) and links to them.
    playerStats: false,
    teamProfiles: false,
    ratingsLeaderboard: false,
    leagueTwitchEmbeds: false,
    vtsPage: true,
    leagueArchive: false,
    // Discord sign-in (Nhost Auth, "VESA Login" app). Permissions come later with /me (#78).
    discordLogin: true,
    // Sign in button in the header. When off, signed-out visitors only get sign-in
    // on the pages that need it; signed-in users keep their account menu.
    headerSignIn: true,
    // /league/teams: public list of the current season's signed-up teams (no statuses).
    leagueTeamsPage: true,
    // /league/application ("My Application": view or edit a submitted application).
    leagueApplicationPage: true,
    // /admin/seasons (create and edit league seasons) and its account-menu link.
    adminSeasons: true,
    // /admin/signup-requests: League admins approve or deny teams' signup
    // change requests made after the priority deadline.
    adminSignupRequests: true,
    // /admin/applications (review league applications together) and its account-menu link.
    adminApplications: true,
    // VESA Ultimate Team cards: /vut gallery and the "Season rewards" section
    // on player profiles. Mock-up, built from the existing scrim/league files.
    vutCards: false,
    // /admin/lobbies (league admins sort teams into lobbies together) and its account-menu link.
    lobbyBoard: true,
    // All ELO on the board, and its "Seed by ELO" button. Off until players' ELO is in the database.
    lobbySeedByElo: false,
    // /admin preview: mock data until Discord login (#78).
    adminPreview: false
  }
};
