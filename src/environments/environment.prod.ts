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
    // Sign in / account menu in the header. Off on prod: there, sign-in is only
    // reached from the league signup page.
    headerSignIn: false,
    // /league/teams: public list of the current season's signed-up teams (no statuses).
    leagueTeamsPage: true,
    // /league/application ("My Application": view or edit a submitted application).
    leagueApplicationPage: true,
    // Edit a submitted signup (team, roster and answers) from My Application,
    // until the priority deadline. Needs core's LeagueService.editSignup.
    leagueSignupEdit: false,
    // /admin/seasons (create and edit league seasons) and its account-menu link.
    adminSeasons: false,
    // VESA Ultimate Team cards: /vut gallery and the "Season rewards" section
    // on player profiles. Mock-up, built from the existing scrim/league files.
    vutCards: false,
    // /admin preview: mock data until Discord login (#78).
    adminPreview: false
  }
};
