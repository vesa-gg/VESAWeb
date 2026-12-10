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
    playersLeaderboard: true,
    // Player profile pages (/players/:id) and links to them.
    playerStats: false,
    teamProfiles: false,
    ratingsLeaderboard: false,
    leagueTwitchEmbeds: false,
    vtsPage: false,
    leagueArchive: false,
    // Discord sign-in (Nhost Auth, "VESA Login" app). Permissions come later with /me (#78).
    discordLogin: false,
    // /admin preview: mock data until Discord login (#78).
    adminPreview: false
  }
};
