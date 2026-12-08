// Dev: local `ng serve` and dev.vesa.gg (`npm run build:dev`).
// vesa.gg uses environment.prod.ts.
export const environment = {
  production: false,
  nhost: {
    subdomain: 'bsgzgiiagytbnyqsvebl',
    region: 'us-east-1'
  },
  discord: {
    inviteUrl: 'https://chat.vesa.gg/league'
  },
  features: {
    playerStats: true,
    ratingsLeaderboard: false,
    leagueTwitchEmbeds: true,
    vtsPage: true,
    leagueArchive: true,
    // /admin preview: mock data until Discord login (#78).
    adminPreview: true
  }
};
