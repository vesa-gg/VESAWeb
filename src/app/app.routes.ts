import { Routes, CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { environment } from '../environments/environment';
import { HomeComponent } from './pages/home/home.component';
import { PlayerStatsComponent } from './pages/player-stats/player-stats.component';
import { GamesComponent } from './pages/games/games.component';
import { LeagueComponent } from './pages/league/league.component';
import { LeagueOverviewComponent } from './pages/league-overview/league-overview.component';
import { LeagueSignupComponent } from './pages/league-signup/league-signup.component';
import { DivisionComponent } from './pages/league/division/division.component';
import { MatchComponent } from './pages/match/match.component';
import { ScrimsComponent } from './pages/scrims/scrims.component';
import { RatingsComponent } from './pages/ratings/ratings.component';
import { PlayerProfileComponent } from './pages/player-profile/player.profile.component';
import { TeamProfileComponent } from './pages/team-profile/team-profile.component';
import { VtsComponent } from './pages/vts/vts.component';
import { AdminComponent } from './pages/admin/admin.component';
import { AdminSeasonsComponent } from './pages/admin-seasons/admin-seasons.component';
import { AuthCallbackComponent } from './pages/auth/auth-callback.component';
import { MyApplicationComponent } from './pages/my-application/my-application.component';
import { LeagueTeamsComponent } from './pages/league-teams/league-teams.component';

const playerStatsGuard: CanActivateFn = () => {
  if (environment.features.playerStats) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const playersLeaderboardGuard: CanActivateFn = () => {
  if (environment.features.playersLeaderboard) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const teamProfilesGuard: CanActivateFn = () => {
    if (environment.features.teamProfiles) {
      return true;
    }
    return inject(Router).createUrlTree(['/']);
};

// /admin preview: dev only, until Discord login (#78).
const adminPreviewGuard: CanActivateFn = () => {
  if (environment.features.adminPreview) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const vtsPageGuard: CanActivateFn = () => {
  if (environment.features.vtsPage) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const discordLoginGuard: CanActivateFn = () => {
  if (environment.features.discordLogin) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const leagueApplicationPageGuard: CanActivateFn = () => {
  if (environment.features.discordLogin && environment.features.leagueApplicationPage) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const leagueTeamsPageGuard: CanActivateFn = () => {
  if (environment.features.leagueTeamsPage) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const adminSeasonsGuard: CanActivateFn = () => {
  if (environment.features.discordLogin && environment.features.adminSeasons) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const adminSignupRequestsGuard: CanActivateFn = () => {
  if (environment.features.discordLogin && environment.features.adminSignupRequests) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const adminApplicationsGuard: CanActivateFn = () => {
  if (environment.features.discordLogin && environment.features.adminApplications) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const vutCardsGuard: CanActivateFn = () => {
  if (environment.features.vutCards) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const lobbyBoardGuard: CanActivateFn = () => {
  if (environment.features.discordLogin && environment.features.lobbyBoard) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

const ratingsLeaderboardGuard: CanActivateFn = () => {
  if (environment.features.ratingsLeaderboard) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};

export const routes: Routes = [
  { path: '', component: HomeComponent },
  { path: 'home', component: HomeComponent },
  { path: 'players/:id', component: PlayerProfileComponent, canActivate: [playerStatsGuard] },
  { path: 'teams/:id', component: TeamProfileComponent, canActivate: [teamProfilesGuard] },
  { path: 'players', component: PlayerStatsComponent, canActivate: [playersLeaderboardGuard] },
  { path: 'games', component: GamesComponent },
  { path: 'scrims', component: ScrimsComponent },
  { path: 'league', component: LeagueOverviewComponent },
  { path: 'league/current-season', component: LeagueComponent },
  { path: 'league/signup', component: LeagueSignupComponent },
  { path: 'league/signup/edit/:teamId', component: LeagueSignupComponent, canActivate: [leagueApplicationPageGuard] },
  { path: 'league/application', component: MyApplicationComponent, canActivate: [leagueApplicationPageGuard] },
  { path: 'league/teams', component: LeagueTeamsComponent, canActivate: [leagueTeamsPageGuard] },
  { path: 'league/:id', component: DivisionComponent },
  { path: 'match/:id', component: MatchComponent },
  { path: 'vts', component: VtsComponent, canActivate: [vtsPageGuard] },
  {
    path: 'vut',
    loadComponent: () => import('./pages/vut/vut-gallery.component').then(m => m.VutGalleryComponent),
    canActivate: [vutCardsGuard],
  },
  // Live season setup; the rest of /admin is still a preview.
  { path: 'admin/seasons', component: AdminSeasonsComponent, canActivate: [adminSeasonsGuard] },
  {
    path: 'admin/signup-requests',
    loadComponent: () =>
      import('./pages/admin-signup-requests/admin-signup-requests.component').then(m => m.AdminSignupRequestsComponent),
    canActivate: [adminSignupRequestsGuard],
  },
  {
    path: 'admin/applications',
    loadComponent: () =>
      import('./pages/admin-applications/admin-applications.component').then(m => m.AdminApplicationsComponent),
    canActivate: [adminApplicationsGuard],
    canDeactivate: [(page: { canLeave(): boolean }) => page.canLeave()],
  },
  // Lazy: only league admins open it.
  {
    path: 'admin/lobbies',
    loadComponent: () => import('./pages/admin-lobbies/admin-lobbies.component').then(m => m.AdminLobbiesComponent),
    canActivate: [lobbyBoardGuard],
    canDeactivate: [(page: { canLeave(): boolean }) => page.canLeave()],
  },
  { path: 'admin', component: AdminComponent, canActivate: [adminPreviewGuard] },
  { path: 'auth/callback', component: AuthCallbackComponent, canActivate: [discordLoginGuard] },
  { path: 'ratings', component: RatingsComponent, canActivate: [ratingsLeaderboardGuard] },
  { path: '**', redirectTo: '' }
];
