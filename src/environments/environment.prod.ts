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
    leagueArchive: false,
    // /admin preview (mock data until Discord login, #78). Checked at runtime:
    // dev.vesa.gg and vesa.gg share the production build.
    adminPreviewHosts: ['localhost', '127.0.0.1', 'dev.vesa.gg']
  }
};
