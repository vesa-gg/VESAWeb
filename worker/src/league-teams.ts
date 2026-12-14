import type { Env } from './env';
import { hasura } from './auth';
import { jsonResponse } from './http';

// GET /api/league/teams -> LeagueTeamsResponse
//
// Public list of every team that signed up for the current league season:
// team name and players, in alphabetical order by team name. Submission times
// and signup order are deliberately left out, so the list doesn't show who
// signed up first (or when). The
// current season is the latest one whose signups have opened, so the list
// stays up after signups close.
//
// Every team is listed, dropped and rejected ones included, and nothing here
// says which: the query never selects league_teams.status or the application
// (review status, score, notes), so they can't leak through this route.
//
// Public and anonymous. Not cached, so a team sees itself right after signing
// up; the page only gets a few hundred views per season.
//
// Off (404) unless LEAGUE_TEAMS_ENABLED is "true". The Angular
// leagueTeamsPage flag only hides the page, not this route, and every
// environment reads production Nhost, so this var is what keeps the list
// private when it needs to be.
export const LEAGUE_TEAMS_PATH = '/api/league/teams';

export interface LeagueTeamsResponse {
  /** Null when no season has opened signups yet. */
  season: { name: string } | null;
  teams: SignedUpTeam[];
}

export interface SignedUpTeam {
  teamName: string;
  /** Display names, in signup slot order. */
  players: string[];
}

interface CurrentSeasonTeams {
  league_seasons: {
    id: string;
    name: string;
    league_teams: {
      team_name: string;
      league_team_players: { player: { display_name: string } | null }[];
    }[];
  }[];
}

export function handleLeagueTeamsRoute(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> | Response | null {
  if (url.pathname !== LEAGUE_TEAMS_PATH) {
    return null;
  }
  if (env.LEAGUE_TEAMS_ENABLED !== 'true') {
    return jsonResponse({ error: 'Not found' }, 404);
  }
  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (!env.NHOST_SUBDOMAIN || !env.NHOST_REGION || !env.NHOST_ADMIN_SECRET) {
    console.error(`${LEAGUE_TEAMS_PATH} is missing Nhost config`);
    return jsonResponse({ error: 'Signed-up teams are not available on this environment' }, 503);
  }
  return leagueTeams(env);
}

async function leagueTeams(env: Env): Promise<Response> {
  let body: LeagueTeamsResponse;
  try {
    body = await currentSeasonTeams(env);
  } catch (err) {
    console.error(`${LEAGUE_TEAMS_PATH} failed:`, err);
    return jsonResponse({ error: 'Could not load signed-up teams' }, 502);
  }

  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/**
 * Selects only names. Keep status, submission times, the application and
 * anything players wrote in the signup (comments, experience, ranks) out of
 * this query: this route is public.
 */
export async function currentSeasonTeams(env: Env, now: Date = new Date()): Promise<LeagueTeamsResponse> {
  const data = await hasura<CurrentSeasonTeams>(
    `query CurrentSeasonSignedUpTeams($now: timestamptz!) {
      league_seasons(
        where: { signup_start_date: { _lte: $now } }
        order_by: { signup_start_date: desc }
        limit: 1
      ) {
        id
        name
        league_teams(order_by: { team_name: asc }) {
          team_name
          league_team_players(order_by: { slot: asc }) {
            player { display_name }
          }
        }
      }
    }`,
    { now: now.toISOString() },
    env,
  );
  return toResponse(data);
}

export function toResponse(data: CurrentSeasonTeams): LeagueTeamsResponse {
  const season = data.league_seasons[0];
  if (!season) {
    return { season: null, teams: [] };
  }
  return {
    season: { name: season.name },
    teams: season.league_teams
      .map((team) => ({
        teamName: team.team_name.trim(),
        players: team.league_team_players
          .map((p) => p.player?.display_name?.trim() ?? '')
          .filter((name) => name.length > 0),
      }))
      .sort(compareTeams),
  };
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/**
 * Alphabetical by team name, ignoring case and accents, then by players, so
 * the order depends only on names and never on when a team signed up.
 */
function compareTeams(a: SignedUpTeam, b: SignedUpTeam): number {
  return (
    collator.compare(a.teamName, b.teamName) ||
    collator.compare(a.players.join('\n'), b.players.join('\n'))
  );
}
