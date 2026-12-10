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
