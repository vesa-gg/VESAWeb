// Dev: local `ng serve` and dev.vesa.gg (`npm run build:dev`).
// vesa.gg uses environment.prod.ts. For a local Nhost, run
// `npm run start:local` instead of editing this file.
import { nhost } from './nhost';

export const environment = {
  production: false,
  nhost,
  discord: {
    inviteUrl: 'https://chat.vesa.gg/league'
  },
  features: {
    // /players: top 100 rated players this Apex season (public/data/elo/leaderboard.json).
    playersLeaderboard: true,
    // Player profile pages (/players/:id) and links to them.
    playerStats: true,
    teamProfiles: false,
    ratingsLeaderboard: false,
    leagueTwitchEmbeds: true,
    vtsPage: true,
    leagueArchive: true,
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
    vutCards: true,
    // /admin/lobbies (league admins sort teams into lobbies together) and its account-menu link.
    lobbyBoard: true,
    // All ELO on the board, and its "Seed by ELO" button. Off until players' ELO is in the database.
    lobbySeedByElo: false,
    // /admin preview: mock data until Discord login (#78).
    adminPreview: true
  }
};
