/**
 * VESAWeb Worker: serves the Angular build (ASSETS binding with
 * single-page-application fallback, see wrangler.jsonc) and the API routes
 * the browser can't call directly.
 */
import type { Env } from './env';
import { handleDiscordUserRoute } from './discord-users';
import { handleLeagueApplicationRoute } from './league-application';
import { handleLeagueApplicationReviewRoute } from './league-application-review';
import { handleLeagueMembersRoute } from './league-members';
import { handleLeagueSeasonRoute } from './league-season';
import { handleLeagueSeasonsRoute } from './league-seasons';
import { handleLeagueTeamsRoute } from './league-teams';
import { handleLeagueSignup, LEAGUE_SIGNUP_PATH } from './league-signup';
import { handleSignupEditRoute } from './league-signup-edit';
import { handleLobbyBoardRoute } from './lobby-board';
import { handleMeRoute } from './me';
import { proxyHuggingFace } from './proxies';
import { handleVtsSignupsRoute } from './vts';

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    const huggingFace = proxyHuggingFace(request, url);
    if (huggingFace) {
      return huggingFace;
    }

    if (url.pathname === LEAGUE_SIGNUP_PATH) {
      return handleLeagueSignup(request, env, ctx);
    }

    const signupEdit = handleSignupEditRoute(request, url, env, ctx);
    if (signupEdit) {
      return signupEdit;
    }

    const leagueApplication = handleLeagueApplicationRoute(request, url, env);
    if (leagueApplication) {
      return leagueApplication;
    }

    const applicationReview = handleLeagueApplicationReviewRoute(request, url, env, ctx);
    if (applicationReview) {
      return applicationReview;
    }

    const leagueTeams = handleLeagueTeamsRoute(request, url, env);
    if (leagueTeams) {
      return leagueTeams;
    }

    const leagueSeason = handleLeagueSeasonRoute(request, url, env);
    if (leagueSeason) {
      return leagueSeason;
    }

    const leagueMembers = handleLeagueMembersRoute(request, url, env);
    if (leagueMembers) {
      return leagueMembers;
    }

    const discordUser = handleDiscordUserRoute(request, url, env, ctx);
    if (discordUser) {
      return discordUser;
    }

    const me = handleMeRoute(request, url, env, ctx);
    if (me) {
      return me;
    }

    const leagueSeasons = handleLeagueSeasonsRoute(request, url, env, ctx);
    if (leagueSeasons) {
      return leagueSeasons;
    }

    const lobbyBoard = handleLobbyBoardRoute(request, url, env, ctx);
    if (lobbyBoard) {
      return lobbyBoard;
    }

    const vtsSignups = handleVtsSignupsRoute(request, url, env, ctx);
    if (vtsSignups) {
      return vtsSignups;
    }

    // Everything else is a static asset or an Angular route (SPA fallback).
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
